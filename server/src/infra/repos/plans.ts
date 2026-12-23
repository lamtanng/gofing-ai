import type { Plan, Subtask } from '@gofind/shared/contracts';
import type { Db } from '../db/db';

/** Owns `plans` and `subtasks`. The plan JSON is stored once; live subtask status/tokens are kept per row. */
export function createPlansRepo(db: Db) {
  const ins = db.prepare(`INSERT INTO plans(id, task_id, session_id, json, created_at) VALUES (?,?,?,?,?)`);
  const insSub = db.prepare(`INSERT INTO subtasks(plan_id, id, status, tokens_used, token_budget, result_json) VALUES (?,?,?,?,?,NULL)
    ON CONFLICT(plan_id, id) DO UPDATE SET status = excluded.status, tokens_used = excluded.tokens_used`);
  const one = db.prepare(`SELECT json FROM plans WHERE id = ?`);
  const subs = db.prepare(`SELECT id, status, tokens_used FROM subtasks WHERE plan_id = ?`);
  const latest = db.prepare(`SELECT id FROM plans WHERE task_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`);
  const ofTask = db.prepare(`SELECT id FROM plans WHERE task_id = ? ORDER BY created_at, rowid`);
  const tasks = db.prepare(`SELECT task_id, MIN(created_at) AS first FROM plans GROUP BY task_id ORDER BY first`);
  const budgetOf = (s: Subtask) => (s.budget?.input_tokens ?? 0) + (s.budget?.output_tokens ?? 0);
  return {
    save(p: Plan, session_id: string | null, at: string) {
      ins.run(p.plan_id, p.task_id, session_id, JSON.stringify(p), at);
      for (const s of p.subtasks) insSub.run(p.plan_id, s.id, s.status ?? 'pending', s.tokens_used ?? 0, budgetOf(s));
    },
    updateSubtask(plan_id: string, s: Subtask) { insSub.run(plan_id, s.id, s.status ?? 'pending', s.tokens_used ?? 0, budgetOf(s)); },
    get(plan_id: string): Plan | undefined {
      const r = one.get(plan_id) as { json: string } | undefined;
      if (!r) return undefined;
      const p = JSON.parse(r.json) as Plan;
      const live = new Map((subs.all(plan_id) as { id: string; status: any; tokens_used: number }[]).map((x) => [x.id, x]));
      p.subtasks = p.subtasks.map((s) => ({ ...s, status: live.get(s.id)?.status ?? s.status, tokens_used: live.get(s.id)?.tokens_used ?? s.tokens_used ?? 0 }));
      return p;
    },
    byTask(task_id: string): Plan[] { return (ofTask.all(task_id) as { id: string }[]).map((r) => this.get(r.id)!); },
    taskIds: (): string[] => (tasks.all() as { task_id: string }[]).map((r) => r.task_id),
    latest: (task_id: string): string | null => (latest.get(task_id) as { id: string } | undefined)?.id ?? null,
    clear() { db.exec(`DELETE FROM subtasks; DELETE FROM plans;`); },
  };
}
export type PlansRepo = ReturnType<typeof createPlansRepo>;
