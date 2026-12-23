import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ACTION_RISK, type ActionType, type ConfirmationCard, type ExecuteFailure, type Viewer } from '@gofind/shared/contracts';
import { slotLabel } from '@gofind/shared/normalize/date';
import { tx, type Db } from '../db/db';
import { createConfirmationsRepo, type ConfirmationRow } from '../repos/confirmations';

export const CONFIRMATION_TTL_MS = 10 * 60e3;

const BookParamsSchema = z.object({
  listing_id: z.string().min(1), slot: z.string().min(1), note: z.string().max(200).optional(),
}).strict();
const MessageParamsSchema = z.object({
  listing_id: z.string().min(1), text_template: z.string().max(1000), text: z.string().max(1000), slot: z.string().optional(),
}).strict();
export type BookParams = z.infer<typeof BookParamsSchema>;
export type MessageParams = z.infer<typeof MessageParamsSchema>;

const SCHEMAS = { book_viewing: BookParamsSchema, send_message: MessageParamsSchema } as const;
const EDITABLE: Record<'book_viewing' | 'send_message', string[]> = { book_viewing: ['slot', 'note'], send_message: ['text'] };
const SLOT = '{{slot}}';

/** Stable JSON (sorted keys) so the hash only depends on content. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().filter((k) => (v as any)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical((v as any)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}
const hashParams = (p: unknown) => createHash('sha256').update(canonical(p)).digest('hex');
const render = (template: string, slot?: string) => (slot ? template.split(SLOT).join(slotLabel(slot)) : template);

export type ActionGateDeps = {
  db: Db;
  realNow: () => Date;
  actor: () => Viewer;
  executors: { book_viewing: (p: BookParams, confirmation_id: string) => unknown; send_message: (p: MessageParams, confirmation_id: string) => unknown };
};

/**
 * The only path to a commit action. A confirmation stores the exact params; execute() runs the executor with
 * params read back from the DB (never from the client), checks token, expiry, one-time use and the params hash.
 */
export function createActionGate(deps: ActionGateDeps) {
  const repo = createConfirmationsRepo(deps.db);
  const now = () => deps.realNow().toISOString();
  const audit = (event: 'create' | 'edit' | 'execute' | 'reject' | 'cancel', action: string, id?: string | null, reason?: string, params?: unknown) =>
    repo.audit({ at: now(), actor: deps.actor(), action, confirmation_id: id ?? null, event, reason: reason ?? null, params });

  const toCard = (r: ConfirmationRow): ConfirmationCard => ({
    id: r.id, action: r.action as ActionType, params: JSON.parse(r.params_json), token: r.token,
    editable: JSON.parse(r.editable_json), expires_at: r.expires_at,
    ...(r.linked_to && { linked_to: r.linked_to }),
    status: r.status as ConfirmationCard['status'],
    ...(r.options_json && { options: JSON.parse(r.options_json) }),
  });

  /** Persist new params: new hash, new token, new expiry. Old token stops working. */
  function reissue(id: string, params: Record<string, unknown>): ConfirmationRow {
    repo.update(id, {
      params_json: JSON.stringify(params), params_hash: hashParams(params), token: randomUUID(),
      expires_at: new Date(deps.realNow().getTime() + CONFIRMATION_TTL_MS).toISOString(),
    });
    return repo.get(id)!;
  }

  function validate(action: 'book_viewing' | 'send_message', params: unknown) {
    const r = SCHEMAS[action].safeParse(params);
    if (!r.success) throw new Error(`invalid params for ${action}: ${r.error.issues.map((i) => i.path.join('.')).join(', ')}`);
    return r.data as Record<string, unknown>;
  }

  return {
    create(action: ActionType, params: Record<string, unknown>, opts: { linked_to?: string; options?: { slots?: string[] } } = {}): ConfirmationCard {
      if (ACTION_RISK[action] === 'financial_legal') {
        audit('reject', action, null, 'blocked: financial_legal', params);
        throw new Error('blocked: financial_legal actions are not allowed in this prototype');
      }
      const a = action as 'book_viewing' | 'send_message';
      let p = validate(a, params);
      if (a === 'send_message') {
        const linkedSlot = opts.linked_to ? (JSON.parse(repo.get(opts.linked_to)?.params_json ?? '{}').slot as string | undefined) : undefined;
        const slot = linkedSlot ?? (p.slot as string | undefined);
        p = { ...p, ...(slot && { slot }), text: render(p.text_template as string, slot) };
      }
      const id = `CF-${randomUUID()}`;
      repo.insert({
        id, action, params_json: JSON.stringify(p), params_hash: hashParams(p), token: randomUUID(),
        expires_at: new Date(deps.realNow().getTime() + CONFIRMATION_TTL_MS).toISOString(), used_at: null, status: 'pending',
        linked_to: opts.linked_to ?? null, options_json: opts.options ? JSON.stringify(opts.options) : null,
        editable_json: JSON.stringify(EDITABLE[a]), created_at: now(),
      });
      audit('create', action, id, undefined, p);
      return toCard(repo.get(id)!);
    },

    edit(id: string, patch: Record<string, unknown>): ConfirmationCard {
      const row = repo.get(id);
      if (!row || row.status !== 'pending') throw new Error(`confirmation ${id} is not pending`);
      const a = row.action as 'book_viewing' | 'send_message';
      const bad = Object.keys(patch).filter((k) => !EDITABLE[a].includes(k));
      if (bad.length) throw new Error(`not editable: ${bad.join(', ')}`);
      if (typeof patch.text === 'string' && !patch.text.trim()) throw new Error('text_empty');
      const old = JSON.parse(row.params_json);
      let next: Record<string, unknown> = { ...old, ...patch };
      if (a === 'send_message' && typeof patch.text === 'string') {
        // Keep the {{slot}} linkage: turn the current slot label back into the placeholder.
        const label = old.slot ? slotLabel(old.slot) : undefined;
        next.text_template = label ? patch.text.split(label).join(SLOT) : patch.text;
      }
      next = validate(a, next);
      const updated = reissue(id, next);
      audit('edit', a, id, undefined, next);
      if (a === 'book_viewing' && patch.slot) {
        for (const m of repo.linkedPending(id)) {
          const mp = JSON.parse(m.params_json);
          const np = { ...mp, slot: next.slot, text: render(mp.text_template, next.slot as string) };
          reissue(m.id, np);
          audit('edit', m.action, m.id, 'linked booking changed', np);
        }
      }
      return toCard(updated);
    },

    execute(id: string, token: string): { ok: true; result: unknown } | { ok: false; reason: ExecuteFailure } {
      const row = repo.get(id);
      const fail = (reason: ExecuteFailure) => {
        audit('reject', row?.action ?? 'unknown', id, reason);
        return { ok: false as const, reason };
      };
      if (!row) return fail('not_found');
      if (row.status === 'cancelled') return fail('cancelled');
      if (row.used_at || row.status === 'used') return fail('used');
      if (row.token !== token) return fail('invalid_token');
      if (deps.realNow().getTime() > Date.parse(row.expires_at)) return fail('expired');
      const params = JSON.parse(row.params_json);
      if (hashParams(params) !== row.params_hash) return fail('hash_mismatch');
      if (row.linked_to && repo.get(row.linked_to)?.status !== 'used') return fail('dependency_pending');
      const a = row.action as 'book_viewing' | 'send_message';
      try {
        const result = tx(deps.db, () => {
          const r = deps.executors[a](params, id);
          repo.update(id, { used_at: now(), status: 'used' });
          return r;
        });
        audit('execute', a, id, undefined, params);
        return { ok: true, result };
      } catch (e) {
        const reason = (e as Error).message;
        return fail(reason === 'listing_unavailable' || reason === 'slot_unavailable' ? reason : 'executor_failed');
      }
    },

    cancel(id: string) {
      const row = repo.get(id);
      if (!row || row.status !== 'pending') return;
      repo.update(id, { status: 'cancelled' });
      audit('cancel', row.action, id);
      // A message linked to this booking could never execute now: cancel it too.
      for (const m of repo.linkedPending(id)) { repo.update(m.id, { status: 'cancelled' }); audit('cancel', m.action, m.id, 'linked booking cancelled'); }
    },

    /** Still pending, but its time to be confirmed is over: it must not be described as waiting. */
    expired: (c: ConfirmationCard) => deps.realNow().getTime() > Date.parse(c.expires_at),
    /** The card as it can be confirmed now: same params, new token and time when the old ones ran out. */
    renew(c: ConfirmationCard): ConfirmationCard {
      if (!this.expired(c) || repo.get(c.id)?.status !== 'pending') return c;
      const card = toCard(reissue(c.id, c.params));
      audit('edit', c.action, c.id, 'renewed', c.params);
      return card;
    },

    /** Every card not used or cancelled, expired ones included (they can be renewed, so they are cancelled like the others). */
    listPending: (): ConfirmationCard[] => repo.listPending().map(toCard),
    get: (id: string) => { const r = repo.get(id); return r ? toCard(r) : undefined; },
    audit: () => repo.auditAll(),
  };
}
export type ActionGate = ReturnType<typeof createActionGate>;
