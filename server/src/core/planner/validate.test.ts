import type { Plan, Subtask } from '@gofind/shared/contracts';
import { validatePlan } from './validate';

const zero = { input_tokens: 0, output_tokens: 0, model_calls: 0, timeout_ms: 100 };
const node = (id: string, over: Partial<Subtask> = {}): Subtask => ({
  id, goal: `goal ${id}`, agent: 'code:search', allowed_tools: ['listings.query'], inputs: [{ from: 'brief', fields: ['areas'] }],
  output_schema: { $ref: 'X' }, depends_on: [], done_when: { check: 'countGte', args: { min: 1 } }, budget: { ...zero },
  needs_confirmation: false, on_failure: { max_retries: 0, fallback: 'none', replan_if: [] }, ...over,
});
const plan = (subtasks: Subtask[], over: Partial<Plan> = {}): Plan => ({
  plan_id: 'PL-x', task_id: 'T', intent: 'search', goals: ['search', 'rank:2'],
  total_budget: { input_tokens: 2000, output_tokens: 1000, model_calls: 2, timeout_ms: 60000, reserve_pct: 20 },
  on_budget_pressure: { at_80_pct: 'a', at_100_pct: 'b' }, parallel_groups: [], sync_points: [], risks: [], replan_triggers: [],
  subtasks, ...over,
});
const errs = (p: unknown) => { const r = validatePlan(p as Plan); return r.ok ? [] : r.errors; };

test('valid two-node chain', () => {
  expect(validatePlan(plan([node('A'), node('B', { depends_on: ['A'], inputs: [{ from: 'subtask:A', fields: ['x'] }] })]))).toEqual({ ok: true });
});
test('cycle and self-dependency rejected', () => {
  expect(errs(plan([node('A', { depends_on: ['B'] }), node('B', { depends_on: ['A'] })])).join()).toMatch(/cycle/);
  expect(errs(plan([node('A', { depends_on: ['A'] })])).join()).toMatch(/itself|cycle/);
});
test('unknown dependency and duplicate ids rejected', () => {
  expect(errs(plan([node('A', { depends_on: ['Z'] })])).join()).toMatch(/unknown/);
  expect(errs(plan([node('A'), node('A')])).join()).toMatch(/duplicate/);
});
test('missing or malformed required fields rejected', () => {
  const bad = node('A') as any; delete bad.done_when; bad.allowed_tools = 'x';
  const e = errs(plan([bad]));
  expect(e.join()).toMatch(/done_when/); expect(e.join()).toMatch(/allowed_tools/);
  expect(errs(plan([node('A', { goal: '' })])).join()).toMatch(/goal/);
  expect(errs(plan([node('A', { agent: 'model:planner' })])).join()).toMatch(/agent/);
});
test('garbage input never throws', () => {
  for (const g of [null, 1, {}, { subtasks: 'x' }, { subtasks: [null] }, plan([]), plan([{} as Subtask])]) {
    expect(() => validatePlan(g as Plan)).not.toThrow();
    expect(validatePlan(g as Plan).ok).toBe(false);
  }
});
test('tools outside the whitelist and direct commit tools rejected', () => {
  expect(errs(plan([node('A', { allowed_tools: ['shell.exec'] })])).join()).toMatch(/tool/);
  expect(errs(plan([node('A', { allowed_tools: ['book_viewing'] })])).join()).toMatch(/tool/);
});
test('model agents get no tools; code/gate agents spend no tokens', () => {
  expect(errs(plan([node('A', { agent: 'model:nlu', allowed_tools: ['listings.query'], budget: { ...zero, input_tokens: 10, output_tokens: 1, model_calls: 1 } })])).join()).toMatch(/model/);
  expect(errs(plan([node('A', { budget: { ...zero, input_tokens: 5 } })])).join()).toMatch(/budget/);
});
test('confirmation is required exactly for gate nodes', () => {
  expect(errs(plan([node('A', { agent: 'gate', allowed_tools: ['gate.createConfirmation'], needs_confirmation: false })])).join()).toMatch(/confirmation/);
  expect(errs(plan([node('A', { needs_confirmation: true })])).join()).toMatch(/confirmation/);
});
test('inputs must come from brief/turn or an upstream subtask', () => {
  expect(errs(plan([node('A'), node('B', { inputs: [{ from: 'subtask:A', fields: ['x'] }] })])).join()).toMatch(/upstream/);
  expect(errs(plan([node('A', { inputs: [{ from: 'web', fields: ['x'] }] })])).join()).toMatch(/input/);
});
test('total budget must cover the subtasks', () => {
  const m = node('A', { agent: 'model:composer', allowed_tools: [], budget: { input_tokens: 900, output_tokens: 450, model_calls: 1, timeout_ms: 12000 } });
  expect(errs(plan([m], { total_budget: { input_tokens: 100, output_tokens: 1000, model_calls: 2, timeout_ms: 60000, reserve_pct: 20 } })).join()).toMatch(/total_budget/);
});
test('parallel groups and sync points must reference known nodes', () => {
  expect(errs(plan([node('A')], { parallel_groups: [['A', 'Q']] })).join()).toMatch(/parallel_groups/);
  expect(errs(plan([node('A')], { sync_points: [{ after: ['A'], node: 'Q' }] })).join()).toMatch(/sync_points/);
});
