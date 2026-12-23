import { randomUUID } from 'node:crypto';
import type { LlmCallRecord, UsageSource } from '@gofind/shared/contracts';
import type { Db } from '../db/db';
import { createAppStateRepo } from './appState';

/** Task id used until the judge sets one via `setTask`. A log label only, not a fact of any task. */
export const DEFAULT_TASK_ID = 'T1';

export type StoredCall = LlmCallRecord & { at: string };
export type TelemetryCtx = { run_id: string; task_id: string; turn: number };

const COLS = ['call_id', 'run_id', 'task_id', 'turn', 'agent', 'subtask_id', 'purpose', 'input_tokens', 'cached_input_tokens',
  'output_tokens', 'usage_source', 'retry_of', 'latency_ms', 'model', 'status', 'at'] as const;

// app_state keys owned by telemetry
const K_RUN = 'run_id';
const K_TASK = 'task_id';
const K_HITS = 'cache_hits'; // { [task_id]: { [agent]: n } }

type Row = Record<(typeof COLS)[number] | 'error_code', string | number | null>;
const toCall = (r: Row): StoredCall => ({
  call_id: r.call_id as string, run_id: r.run_id as string, task_id: r.task_id as string, turn: Number(r.turn),
  agent: r.agent as string, subtask_id: (r.subtask_id as string | null) ?? null, purpose: r.purpose as string,
  input_tokens: Number(r.input_tokens), cached_input_tokens: Number(r.cached_input_tokens), output_tokens: Number(r.output_tokens),
  usage_source: r.usage_source as UsageSource, retry_of: (r.retry_of as string | null) ?? null, latency_ms: Number(r.latency_ms),
  model: r.model as string, status: r.status as 'ok' | 'error', at: r.at as string,
  ...(r.error_code !== null && { error_code: r.error_code as string }),
});

/**
 * Owns tables `llm_calls`, `llm_call_errors` and `turns`, plus the app_state keys `run_id`, `task_id`, `cache_hits`.
 * Rows hold only ids, counters, labels and error codes: never prompts, responses, error text or credentials.
 */
export function createTelemetry(db: Db, opts: { now?: () => Date } = {}) {
  const now = opts.now ?? (() => new Date());
  const state = createAppStateRepo(db);
  const ins = db.prepare(`INSERT INTO llm_calls(${COLS.join(',')}) VALUES (${COLS.map(() => '?').join(',')})`);
  const insErr = db.prepare(`INSERT INTO llm_call_errors(call_id, code) VALUES (?, ?)`);
  const SELECT = `SELECT c.*, e.code AS error_code FROM llm_calls c LEFT JOIN llm_call_errors e ON e.call_id = c.call_id`;
  const selAll = db.prepare(`${SELECT} ORDER BY c.rowid`);
  const selTask = db.prepare(`${SELECT} WHERE c.task_id = ? ORDER BY c.rowid`);
  const maxTurn = db.prepare(`SELECT COALESCE(MAX(turn), 0) AS t FROM turns WHERE task_id = ?`);
  const insTurn = db.prepare(`INSERT INTO turns(task_id, turn, started_at) VALUES (?, ?, ?)`);
  const setDur = db.prepare(`UPDATE turns SET duration_ms = ? WHERE task_id = ? AND turn = ?`);
  const sumDur = db.prepare(`SELECT COALESCE(SUM(duration_ms), 0) AS d FROM turns WHERE task_id = ?`);
  const tasks = db.prepare(`SELECT task_id, MIN(at) AS first FROM (
      SELECT task_id, at FROM llm_calls UNION ALL SELECT task_id, started_at AS at FROM turns
    ) GROUP BY task_id ORDER BY first, task_id`);

  const runId = (): string => {
    let id = state.get<string>(K_RUN);
    if (!id) { id = `${now().toISOString().slice(0, 10)}-${randomUUID().slice(0, 8)}`; state.set(K_RUN, id); }
    return id;
  };
  const taskId = (): string => state.get<string>(K_TASK) ?? DEFAULT_TASK_ID;
  const turnOf = (task: string): number => Number((maxTurn.get(task) as { t: number }).t);
  const hits = () => state.get<Record<string, Record<string, number>>>(K_HITS) ?? {};

  return {
    record(r: LlmCallRecord) {
      const row: StoredCall = { ...r, subtask_id: r.subtask_id ?? null, retry_of: r.retry_of ?? null,
        latency_ms: Math.max(0, Math.round(r.latency_ms)), at: now().toISOString() };
      ins.run(...COLS.map((c) => row[c] as string | number | null));
      if (r.error_code) insErr.run(r.call_id, r.error_code);
    },
    calls: (task_id?: string): StoredCall[] =>
      ((task_id === undefined ? selAll.all() : selTask.all(task_id)) as Row[]).map(toCall),
    ctx: (): TelemetryCtx => {
      const task = taskId();
      return { run_id: runId(), task_id: task, turn: turnOf(task) };
    },
    setTask(task_id: string) {
      const id = String(task_id ?? '').trim();
      if (!id) throw new Error('invalid_task_id');
      state.set(K_TASK, id);
    },
    /** Start a new turn of the current task and return its number (1-based, per task). */
    nextTurn(): number {
      const task = taskId();
      const n = turnOf(task) + 1;
      insTurn.run(task, n, now().toISOString());
      return n;
    },
    /** Record server processing time of the current turn of the current task. No-op before the first turn. */
    finishTurn(ms: number) {
      const task = taskId();
      const n = turnOf(task);
      if (n > 0) setDur.run(Math.max(0, Math.round(ms)), task, n);
    },
    durationMs: (task_id: string): number => Number((sumDur.get(task_id) as { d: number }).d),
    taskIds: (): string[] => (tasks.all() as { task_id: string }[]).map((r) => r.task_id),
    /** A response served from cache: not a model call, so it is counted here and never in `llm_calls`. */
    cacheHit(agent: string) {
      const all = hits();
      const task = taskId();
      const t = (all[task] ??= {});
      t[agent] = (t[agent] ?? 0) + 1;
      state.set(K_HITS, all);
    },
    cacheHits(task_id?: string): number {
      const all = hits();
      const tasksToSum = task_id === undefined ? Object.keys(all) : [task_id];
      return tasksToSum.reduce((s, t) => s + Object.values(all[t] ?? {}).reduce((a, b) => a + b, 0), 0);
    },
  };
}
export type Telemetry = ReturnType<typeof createTelemetry>;
