import type { Plan, Subtask } from '@gofind/shared/contracts';
import { createBudget } from './budget';
import { runPlan, type StepCtx, type StepResult } from './run';

const B = { input_tokens: 0, output_tokens: 0, model_calls: 0, timeout_ms: 1000 };
const st = (id: string, depends_on: string[] = [], o: Partial<Subtask> = {}): Subtask => ({
  id, goal: id, agent: 'code:x', allowed_tools: [], inputs: [], output_schema: {}, depends_on,
  done_when: { check: 'ok', args: {} }, budget: B, needs_confirmation: false, on_failure: { max_retries: 0, fallback: 'none', replan_if: [] }, ...o,
});
const plan: Plan = {
  plan_id: 'P1', task_id: 'T', intent: 'search_compare_book_draft', goals: [],
  total_budget: { input_tokens: 5000, output_tokens: 1000, model_calls: 3, timeout_ms: 30000, reserve_pct: 20 },
  on_budget_pressure: { at_80_pct: 'composer_compact_mode', at_100_pct: 'template_fallback_no_more_model_calls' },
  parallel_groups: [['S5', 'S6']], sync_points: [{ after: ['S5', 'S6'], node: 'S7' }], risks: [], replan_triggers: ['no_results'],
  subtasks: [
    st('S1'), st('S2', ['S1']), st('S3', ['S2']), st('S4', ['S3']), st('S5', ['S4']), st('S6', ['S4']), st('S7', ['S5', 'S6']),
    st('S8', ['S7'], { agent: 'model:composer' }), st('S9', ['S7'], { agent: 'gate', needs_confirmation: true }),
    st('S10', ['S8', 'S9'], { agent: 'gate', needs_confirmation: true }),
  ],
};
type H = (ctx: StepCtx) => StepResult | Promise<StepResult>;
function fakeHandlers(log: string[], delays: Record<string, number> = {}, over: Record<string, H> = {}) {
  return Object.fromEntries(plan.subtasks.map((s) => [s.id, async (ctx: StepCtx) => {
    log.push(`start:${s.id}`);
    if (delays[s.id]) await new Promise((r) => setTimeout(r, delays[s.id]));
    const r = over[s.id] ? await over[s.id](ctx) : { output: s.id };
    log.push(`end:${s.id}`);
    return r;
  }]));
}
let updates: Subtask[] = [];
beforeEach(() => { updates = []; });
const opts = (o: Partial<{ budget: ReturnType<typeof createBudget> }> = {}) =>
  ({ budget: o.budget ?? createBudget(plan.total_budget), onUpdate: (s: Subtask) => updates.push({ ...s }) });
const finalStatus = (id: string) => updates.filter((u) => u.id === id).at(-1)?.status;

// plan cases
test('topological order and parallel layer', async () => {
  const log: string[] = []; const h = fakeHandlers(log, { S5: 30, S6: 30 });
  await runPlan(plan, h, opts());
  expect(log.indexOf('start:S6')).toBeLessThan(log.indexOf('end:S5'));
  expect(log.indexOf('start:S7')).toBeGreaterThan(Math.max(log.indexOf('end:S5'), log.indexOf('end:S6')));
});
test('confirmation nodes end in waiting_confirmation', async () => {
  const r = await runPlan(plan, fakeHandlers([]), opts());
  expect(r.status).toBe('waiting_confirmation');
  expect(finalStatus('S9')).toBe('waiting_confirmation'); expect(finalStatus('S8')).toBe('done');
});
test('budget exhausted → model step runs in degraded mode', async () => {
  const b = createBudget({ ...plan.total_budget, input_tokens: 10, output_tokens: 0 }); b.add(10);
  let seen: string | undefined;
  const h = fakeHandlers([], {}, { S8: (ctx) => { seen = ctx.pressure; return { output: {}, status: 'degraded' }; } });
  await runPlan(plan, h, opts({ budget: b }));
  expect(seen).toBe('exhausted'); expect(finalStatus('S8')).toBe('degraded');
});
test('replan trigger stops dependents', async () => {
  const h = fakeHandlers([], {}, { S3: () => ({ output: [], replan: { trigger: 'no_results' } }) });
  const r = await runPlan(plan, h, opts());
  expect(r).toMatchObject({ status: 'needs_input', replan: { trigger: 'no_results' } });
  expect(updates.find((u) => u.id === 'S4')!.status).toBe('skipped');
  expect(finalStatus('S10')).toBe('skipped');
});

// edge cases
test('results flow to dependents via ctx.results; tokens counted into the budget and subtask', async () => {
  const b = createBudget(plan.total_budget); let seen: unknown;
  const h = fakeHandlers([], {}, { S8: () => ({ output: 'm', tokens: 120 }), S10: (ctx) => { seen = ctx.results.S8; return { output: 1 }; } });
  const r = await runPlan(plan, h, opts({ budget: b }));
  expect(seen).toBe('m'); expect(b.used()).toBe(120); expect(r.results.S1).toBe('S1');
  expect(updates.filter((u) => u.id === 'S8').at(-1)?.tokens_used).toBe(120);
});
test('each subtask goes pending → running → final', async () => {
  await runPlan(plan, fakeHandlers([]), opts());
  expect(updates.filter((u) => u.id === 'S1').map((u) => u.status)).toEqual(['running', 'done']);
});
test('handler throws: retried per on_failure, then failed; dependents skipped; plan failed', async () => {
  let n = 0;
  const p2 = { ...plan, subtasks: plan.subtasks.map((s) => (s.id === 'S5' ? { ...s, on_failure: { ...s.on_failure, max_retries: 1 } } : s)) };
  const h = fakeHandlers([], {}, { S5: () => { n++; throw new Error('boom'); } });
  const r = await runPlan(p2, h, opts());
  expect(n).toBe(2); expect(r.status).toBe('failed');
  expect(finalStatus('S5')).toBe('failed'); expect(finalStatus('S7')).toBe('skipped'); expect(finalStatus('S6')).toBe('done');
});
test('subtask timeout counts as failure', async () => {
  const p2 = { ...plan, subtasks: plan.subtasks.map((s) => (s.id === 'S1' ? { ...s, budget: { ...B, timeout_ms: 10 } } : s)) };
  const r = await runPlan(p2, fakeHandlers([], { S1: 50 }), opts());
  expect(r.status).toBe('failed'); expect(finalStatus('S1')).toBe('failed');
});
test('missing handler → failed, not a crash', async () => {
  const h = fakeHandlers([]); delete (h as any).S2;
  expect((await runPlan(plan, h, opts())).status).toBe('failed');
});
test('cycle in plan is rejected before running anything', async () => {
  const log: string[] = [];
  const p2 = { ...plan, subtasks: [st('A', ['B']), st('B', ['A'])] };
  await expect(runPlan(p2, fakeHandlers(log), opts())).rejects.toThrow(/cycle/);
  expect(log).toEqual([]);
});
test('budget pressure thresholds', () => {
  const b = createBudget({ input_tokens: 80, output_tokens: 20, model_calls: 1, timeout_ms: 1, reserve_pct: 0 });
  expect(b.pressure()).toBe('ok'); b.add(79); expect(b.pressure()).toBe('ok');
  b.add(1); expect(b.pressure()).toBe('compact'); b.add(20); expect(b.pressure()).toBe('exhausted');
});
