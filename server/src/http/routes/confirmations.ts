import { z } from 'zod';
import type { ExecuteFailure, ExecuteResponse } from '@gofind/shared/contracts';
import type { FastifyInstance } from 'fastify';
import { scrubPii } from '../../core/privacy/pii';
import { availableSlots, isForRent } from '../../core/search/slots';
import type { Ctx } from '../context';

const EditBody = z.object({ slot: z.string().max(40).optional(), note: z.string().max(300).optional(), text: z.string().max(1000).optional() }).strict();
const ExecBody = z.object({ token: z.string().max(100) }).strict();
const STATUS: Partial<Record<ExecuteFailure, number>> = { not_found: 404, blocked: 403 };
const bad = (code: string) => Object.assign(new Error(code), { statusCode: 400 });

export function confirmationRoutes(app: FastifyInstance, c: Ctx) {
  /** Edit re-issues hash + token (old token stops working). Slots must be free; texts are PII-scrubbed. */
  app.post<{ Params: { id: string } }>('/api/confirmations/:id/edit', async (req, reply) => {
    const patch = EditBody.parse(req.body ?? {});
    const card = c.gate.get(req.params.id);
    if (!card) return reply.code(404).send({ ok: false, reason: 'not_found' });
    if (patch.slot !== undefined) {
      const l = card.action === 'book_viewing' ? c.svc.byId(card.params.listing_id) : undefined;
      if (l && !isForRent(l)) throw bad('listing_unavailable');
      if (!l || !availableSlots(l, null, c.clock.now(), c.commits.bookedKeys()).includes(patch.slot)) throw bad('slot_unavailable');
    }
    if (patch.text !== undefined && !patch.text.trim()) throw bad('text_empty');
    const clean = {
      ...patch,
      ...(patch.text !== undefined && { text: scrubPii(patch.text).text }),
      ...(patch.note !== undefined && { note: scrubPii(patch.note).text }),
    };
    try {
      return c.gate.edit(card.id, clean);
    } catch {
      throw bad('not_editable');
    }
  });

  /** User dismissed the card: it (and a linked message) can no longer execute. */
  app.post<{ Params: { id: string } }>('/api/confirmations/:id/cancel', async (req, reply) => {
    const card = c.gate.get(req.params.id);
    if (!card) return reply.code(404).send({ ok: false, reason: 'not_found' });
    if (card.status !== 'pending') return reply.code(409).send({ ok: false, reason: card.status === 'used' ? 'used' : 'cancelled' });
    c.gate.cancel(card.id);
    return c.gate.get(card.id);
  });

  /** The only commit path: params are read from the DB by the gate; the client sends only id + token. */
  app.post<{ Params: { id: string } }>('/api/confirmations/:id/execute', async (req, reply) => {
    const { token } = ExecBody.parse(req.body ?? {});
    const r = c.gate.execute(req.params.id, token);
    if (r.ok) {
      const card = c.gate.get(req.params.id);
      return { ok: true, result: r.result, blocks: card ? c.orchestrator.confirmed(card) : [] } satisfies ExecuteResponse;
    }
    return reply.code(STATUS[r.reason] ?? 409).send(r);
  });
}
