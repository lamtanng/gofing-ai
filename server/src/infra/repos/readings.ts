import type { Db } from '../db/db';

export type Reading = { turn: number; /** who read the message: the model, the mock responder, or the rule parser after the model failed */ source: string; model: unknown; final: unknown };

const parse = (s: string): unknown => { try { return JSON.parse(s); } catch { return s; } };

/**
 * Owns `nlu_readings`: for each turn, what the reading step returned and what code made of it, so a wrong answer can be
 * traced to the model or to the code. Shown in the log view only, never in the export. The caller passes text that has
 * already been through `scrubPii`; the reading holds labels and words of the user's (scrubbed) message, no listing text.
 */
export function createReadingsRepo(db: Db) {
  const ins = db.prepare(`INSERT INTO nlu_readings(task_id, turn, source, model_json, final_json) VALUES (?,?,?,?,?)
    ON CONFLICT(task_id, turn) DO UPDATE SET source = excluded.source, model_json = excluded.model_json, final_json = excluded.final_json`);
  const sel = db.prepare(`SELECT turn, source, model_json, final_json FROM nlu_readings WHERE task_id = ? ORDER BY turn`);
  return {
    save(task_id: string, turn: number, source: string, model_json: string, final_json: string) { ins.run(task_id, turn, source, model_json, final_json); },
    byTask: (task_id: string): Reading[] =>
      (sel.all(task_id) as { turn: number; source: string; model_json: string; final_json: string }[])
        .map((r) => ({ turn: Number(r.turn), source: r.source, model: parse(r.model_json), final: parse(r.final_json) })),
  };
}
export type ReadingsRepo = ReturnType<typeof createReadingsRepo>;
