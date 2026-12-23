import { ExportLogSchema } from './index';

const specLog = {
  run_id: '2026-12-20-01', model: 'tên model', provider_host: 'api.example.com',
  tasks: [{
    task_id: 'T1', duration_ms: 8400, plan: { note: 'kế hoạch đã sinh, nếu nhiệm vụ có kế hoạch' },
    subtasks: [{ id: 'S1', status: 'done', tokens_used: 820, token_budget: 1000 }],
    calls: [{ call_id: 'c1', turn: 1, agent: 'planner', subtask_id: 'S1', purpose: 'plan', input_tokens: 640,
      cached_input_tokens: 0, output_tokens: 180, usage_source: 'provider', retry_of: null, latency_ms: 1900 }],
    totals: { calls: 1, input_tokens: 640, output_tokens: 180, total_tokens: 820 },
  }],
};

test('export schema accepts the spec log example', () => expect(ExportLogSchema.safeParse(specLog).success).toBe(true));
test('export schema allows extra fields', () => {
  const extra = structuredClone(specLog) as any;
  extra.tasks[0].plans = []; extra.tasks[0].totals.cache_hits = 2; extra.tasks[0].calls[0].status = 'ok';
  expect(ExportLogSchema.safeParse(extra).success).toBe(true);
});
test('export schema rejects a call missing a required field', () => {
  const bad = structuredClone(specLog) as any;
  delete bad.tasks[0].calls[0].cached_input_tokens;
  expect(ExportLogSchema.safeParse(bad).success).toBe(false);
});
