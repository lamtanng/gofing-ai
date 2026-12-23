import { randomUUID } from 'node:crypto';
import type { AssistantBlock } from '@gofind/shared/contracts';
import type { Db } from '../db/db';

export type SessionState = {
  id: string; user_id: string; created_at: string;
  last_results: string[]; focus_listing_id: string | null; pending_question: any | null;
};
export type MessageRow = { id: string; role: 'user' | 'assistant'; text: string; blocks: AssistantBlock[] | null; at: string };

/** Owns `sessions` and `messages`. A session is the short-term context; the Brief (long-term) lives elsewhere. */
export function createSessionsRepo(db: Db) {
  const latest = db.prepare(`SELECT * FROM sessions WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`);
  const one = db.prepare(`SELECT * FROM sessions WHERE id = ?`);
  const ins = db.prepare(`INSERT INTO sessions(id, user_id, created_at) VALUES (?,?,?)`);
  const insMsg = db.prepare(`INSERT INTO messages(id, session_id, role, text, blocks_json, at) VALUES (?,?,?,?,?,?)`);
  const msgs = db.prepare(`SELECT * FROM messages WHERE session_id = ? ORDER BY rowid`);
  const recentUser = db.prepare(`SELECT text FROM messages WHERE session_id = ? AND role = 'user' ORDER BY rowid DESC LIMIT ?`);

  const toState = (r: any): SessionState => ({
    id: r.id, user_id: r.user_id, created_at: r.created_at, last_results: JSON.parse(r.last_results_json),
    focus_listing_id: r.focus_listing_id ?? null, pending_question: r.pending_question_json ? JSON.parse(r.pending_question_json) : null,
  });
  const create = (user_id: string, at: string): SessionState => { const id = `SS-${randomUUID()}`; ins.run(id, user_id, at); return toState(one.get(id)); };

  return {
    create,
    current(user_id: string, at: string): SessionState { const r = latest.get(user_id); return r ? toState(r) : create(user_id, at); },
    get(id: string): SessionState | undefined { const r = one.get(id); return r ? toState(r) : undefined; },
    update(id: string, f: Partial<Pick<SessionState, 'last_results' | 'focus_listing_id' | 'pending_question'>>) {
      const sets: string[] = []; const vals: any[] = [];
      if (f.last_results !== undefined) { sets.push('last_results_json = ?'); vals.push(JSON.stringify(f.last_results)); }
      if (f.focus_listing_id !== undefined) { sets.push('focus_listing_id = ?'); vals.push(f.focus_listing_id); }
      if (f.pending_question !== undefined) { sets.push('pending_question_json = ?'); vals.push(f.pending_question === null ? null : JSON.stringify(f.pending_question)); }
      if (sets.length) db.prepare(`UPDATE sessions SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
    },
    addMessage(session_id: string, role: 'user' | 'assistant', text: string, blocks: AssistantBlock[] | null, at: string) {
      insMsg.run(`MS-${randomUUID()}`, session_id, role, text, blocks ? JSON.stringify(blocks) : null, at);
    },
    messages: (session_id: string): MessageRow[] => (msgs.all(session_id) as any[]).map((r) => ({
      id: r.id, role: r.role, text: r.text, blocks: r.blocks_json ? JSON.parse(r.blocks_json) : null, at: r.at,
    })),
    recentUserTexts: (session_id: string, n: number): string[] => (recentUser.all(session_id, n) as { text: string }[]).map((r) => r.text).reverse(),
    resetResultsAll() { db.exec(`UPDATE sessions SET last_results_json = '[]', focus_listing_id = NULL, pending_question_json = NULL`); },
    clearAll() { db.exec(`DELETE FROM messages; DELETE FROM sessions;`); },
  };
}
export type SessionsRepo = ReturnType<typeof createSessionsRepo>;
