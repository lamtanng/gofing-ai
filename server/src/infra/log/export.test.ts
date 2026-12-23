import { ExportLogSchema, type LlmCallRecord, type Plan } from '@gofind/shared/contracts';
import { openDb } from '../db/db';
import { createKeyStore } from '../llm/keyStore';
import { createPlansRepo } from '../repos/plans';
import { createTelemetry } from '../repos/telemetry';
import { exportLog } from './export';

const KEY = 'sk-test-SECRET-1234567890';
const rec = (over: Partial<LlmCallRecord> = {}): LlmCallRecord => ({
  call_id: 'c1', run_id: 'r', task_id: 'T1', turn: 1, agent: 'nlu', subtask_id: null, purpose: 'nlu',
  input_tokens: 10, cached_input_tokens: 2, output_tokens: 5, usage_source: 'provider', retry_of: null,
  latency_ms: 12, model: 'm', status: 'ok', ...over,
});
const plan = (id: string, task: string) => ({ plan_id: id, task_id: task, goals: [], total_budget: 3000,
  subtasks: [{ id: 'S1', status: 'done', tokens_used: 15, budget: { input_tokens: 700, output_tokens: 200 } }] }) as unknown as Plan;

function setup() {
  const db = openDb(':memory:');
  const telemetry = createTelemetry(db); const plans = createPlansRepo(db); const keys = createKeyStore();
  return { db, telemetry, plans, keys };
}
test('groups by task with plan, all plans, subtasks with plan_id, calls and totals; validates against the schema', () => {
  const d = setup();
  d.telemetry.setTask('T1'); d.telemetry.nextTurn(); d.telemetry.finishTurn(40);
  d.telemetry.record(rec()); d.telemetry.record(rec({ call_id: 'c2', agent: 'composer', input_tokens: 100, output_tokens: 50 }));
  d.plans.save(plan('PL-1', 'T1'), null, '2026-12-17T03:00:00Z'); d.plans.save(plan('PL-2', 'T1'), null, '2026-12-17T03:01:00Z');
  d.telemetry.cacheHit('nlu');
  const log = exportLog(d);
  expect(ExportLogSchema.safeParse(log).success).toBe(true);
  const t = log.tasks[0] as any;
  expect(t).toMatchObject({ task_id: 'T1', duration_ms: 40 });
  expect(t.plan.plan_id).toBe('PL-2'); expect(t.plans.map((p: any) => p.plan_id)).toEqual(['PL-1', 'PL-2']);
  expect(t.subtasks).toEqual([
    expect.objectContaining({ plan_id: 'PL-1', id: 'S1', status: 'done', tokens_used: 15, token_budget: 900 }),
    expect.objectContaining({ plan_id: 'PL-2', id: 'S1' }),
  ]);
  expect(t.totals).toEqual({ calls: 2, input_tokens: 110, cached_input_tokens: 4, output_tokens: 55, total_tokens: 165, cache_hits: 1 });
});
test('provider_host/model are "mock" without a key; host only (never the key or path) with one', () => {
  const d = setup();
  expect(exportLog(d)).toMatchObject({ provider_host: 'mock', model: 'mock', tasks: [] });
  d.keys.set({ baseUrl: 'https://api.example.com/v1', model: 'gpt-x', apiKey: KEY });
  const log = exportLog(d);
  expect(log).toMatchObject({ provider_host: 'api.example.com', model: 'gpt-x' });
  expect(JSON.stringify(log)).not.toContain(KEY);
});
test('a task with a plan but no calls is still exported', () => {
  const d = setup(); d.plans.save(plan('PL-9', 'T9'), null, '2026-12-17T03:00:00Z');
  expect(exportLog(d).tasks.map((t) => t.task_id)).toEqual(['T9']);
});
