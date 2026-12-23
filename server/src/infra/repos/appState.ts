import type { Db } from '../db/db';

/** Small key/value store for process-wide state that must survive restarts (clock, role, task id, run id). */
export function createAppStateRepo(db: Db) {
  const sel = db.prepare(`SELECT value_json FROM app_state WHERE key = ?`);
  const up = db.prepare(`INSERT INTO app_state(key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`);
  const del = db.prepare(`DELETE FROM app_state WHERE key = ?`);
  return {
    get<T = unknown>(key: string): T | undefined {
      const row = sel.get(key) as { value_json: string } | undefined;
      return row ? (JSON.parse(row.value_json) as T) : undefined;
    },
    set(key: string, value: unknown) { up.run(key, JSON.stringify(value)); },
    del(key: string) { del.run(key); },
  };
}
export type AppStateRepo = ReturnType<typeof createAppStateRepo>;
