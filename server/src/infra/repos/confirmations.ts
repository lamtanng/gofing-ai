import type { Viewer } from '@gofind/shared/contracts';
import type { Db } from '../db/db';

export type ConfirmationRow = {
  id: string; action: string; params_json: string; params_hash: string; token: string; expires_at: string;
  used_at: string | null; status: string; linked_to: string | null; options_json: string | null;
  editable_json: string; created_at: string;
};
export type AuditEvent = 'create' | 'edit' | 'execute' | 'reject' | 'cancel';
export type AuditEntry = {
  at: string; actor: Viewer; action: string; confirmation_id?: string | null; event: AuditEvent;
  reason?: string | null; params?: unknown;
};
export type AuditRow = { id: number; at: string; actor_json: string; action: string; confirmation_id: string | null;
  event: AuditEvent; reason: string | null; params_json: string | null };

const COLS = ['id', 'action', 'params_json', 'params_hash', 'token', 'expires_at', 'used_at', 'status', 'linked_to',
  'options_json', 'editable_json', 'created_at'] as const;

/** Owns tables `confirmations` and `audit_log` (append-only). */
export function createConfirmationsRepo(db: Db) {
  const ins = db.prepare(`INSERT INTO confirmations(${COLS.join(',')}) VALUES (${COLS.map(() => '?').join(',')})`);
  const sel = db.prepare(`SELECT * FROM confirmations WHERE id = ?`);
  const pending = db.prepare(`SELECT * FROM confirmations WHERE status = 'pending' ORDER BY created_at, id`);
  const linked = db.prepare(`SELECT * FROM confirmations WHERE linked_to = ? AND status = 'pending'`);
  const aud = db.prepare(`INSERT INTO audit_log(at, actor_json, action, confirmation_id, event, reason, params_json) VALUES (?,?,?,?,?,?,?)`);
  const audAll = db.prepare(`SELECT * FROM audit_log ORDER BY id`);
  return {
    insert(r: ConfirmationRow) { ins.run(...COLS.map((c) => r[c])); },
    get: (id: string) => sel.get(id) as ConfirmationRow | undefined,
    update(id: string, fields: Partial<ConfirmationRow>) {
      const keys = Object.keys(fields) as (keyof ConfirmationRow)[];
      if (!keys.length) return;
      db.prepare(`UPDATE confirmations SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
        .run(...keys.map((k) => fields[k] as any), id);
    },
    listPending: () => pending.all() as ConfirmationRow[],
    linkedPending: (id: string) => linked.all(id) as ConfirmationRow[],
    audit(e: AuditEntry) {
      aud.run(e.at, JSON.stringify(e.actor), e.action, e.confirmation_id ?? null, e.event, e.reason ?? null,
        e.params === undefined ? null : JSON.stringify(e.params));
    },
    auditAll: () => audAll.all() as AuditRow[],
  };
}
export type ConfirmationsRepo = ReturnType<typeof createConfirmationsRepo>;
