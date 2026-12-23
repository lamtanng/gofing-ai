import { BLOCK_BUDGETS, DEFAULT_SHORTLIST_N } from './blocks';
import { buildPlan } from './build';
import { validatePlan } from './validate';

const SAMPLE_GOALS = ['search', 'rank:3', 'distance:landmark', 'book:best', 'draft_message:best'];

// ---- plan cases ----
test('sample goals → S1..S10 with spec dependencies', () => {
  const p = buildPlan({ task_id: 'T1', goals: SAMPLE_GOALS })!;
  expect(p.subtasks.map((s) => [s.id, s.depends_on])).toEqual([
    ['S1', []], ['S2', ['S1']], ['S3', ['S2']], ['S4', ['S3']], ['S5', ['S4']], ['S6', ['S4']],
    ['S7', ['S5', 'S6']], ['S8', ['S7']], ['S9', ['S7']], ['S10', ['S8']]]);
  expect(p.parallel_groups).toEqual([['S5', 'S6'], ['S8', 'S9']]);
  expect(p.subtasks.filter((s) => s.needs_confirmation).map((s) => s.id)).toEqual(['S9', 'S10']);
  expect(p.total_budget).toMatchObject({ input_tokens: 1920, output_tokens: 780, model_calls: 2, reserve_pct: 20 });
  expect(validatePlan(p)).toEqual({ ok: true });
});
test('every subtask has all required fields', () => {
  for (const s of buildPlan({ task_id: 'T1', goals: SAMPLE_GOALS })!.subtasks)
    for (const f of ['id', 'goal', 'agent', 'allowed_tools', 'inputs', 'output_schema', 'depends_on', 'done_when', 'budget', 'needs_confirmation', 'on_failure']) expect(s).toHaveProperty(f);
});
test('search + rank only → no slot/compose/gate nodes', () => expect(buildPlan({ task_id: 'T2', goals: ['search', 'rank:3'] })!.subtasks.map((s) => s.id)).toEqual(['S1', 'S2', 'S3', 'S4']));
test('single goal → no plan', () => expect(buildPlan({ task_id: 'T3', goals: ['search'] })).toBeNull());
test('no sample data leaks into plan', () => {
  const s = JSON.stringify(buildPlan({ task_id: 'T1', goals: SAMPLE_GOALS }));
  expect(s).not.toMatch(/Bình Thạnh|Phú Nhuận|12000000|L0\d\d/);
});
test('cycle detected', () => {
  const p = buildPlan({ task_id: 'T1', goals: SAMPLE_GOALS })!; p.subtasks[0].depends_on = ['S10'];
  expect(validatePlan(p)).toMatchObject({ ok: false });
});
test('nlu call pre-recorded on S1', () => expect(buildPlan({ task_id: 'T1', goals: SAMPLE_GOALS, nluCall: { call_id: 'c1', tokens: 850 } })!.subtasks[0]).toMatchObject({ status: 'done', tokens_used: 850 }));

// ---- spec §8.4 shape ----
test('full plan matches spec §8.4 agents, tools, checks, budgets and plan-level fields', () => {
  const p = buildPlan({ task_id: 'T1', goals: SAMPLE_GOALS })!;
  expect(p).toMatchObject({
    task_id: 'T1', intent: 'search_compare_book_draft', goals: SAMPLE_GOALS,
    on_budget_pressure: { at_80_pct: 'composer_compact_mode', at_100_pct: 'template_fallback_no_more_model_calls' },
    sync_points: [{ after: ['S5', 'S6'], node: 'S7' }],
  });
  expect(p.plan_id).toMatch(/^PL-[0-9a-f-]{36}$/);
  expect(p.subtasks.map((s) => s.agent)).toEqual(['model:nlu', 'code:brief', 'code:search', 'code:rank', 'code:geo', 'code:slots', 'code:decide', 'model:composer', 'gate', 'gate']);
  expect(p.subtasks.map((s) => s.done_when.check)).toEqual(['zodValid', 'briefHas', 'countGte', 'shortlistDistinct', 'allHaveDistanceOrNoData',
    'slotsComputed', 'proposalHasListingAndSlotsOrQuestion', 'composerValid', 'confirmationCreated', 'confirmationCreated']);
  expect(p.subtasks[0].budget).toEqual(BLOCK_BUDGETS.nlu);
  expect(p.subtasks[7].budget).toEqual(BLOCK_BUDGETS.composer);
  expect(p.subtasks.map((s) => s.budget.timeout_ms)).toEqual([8000, 200, 500, 200, 100, 100, 100, 12000, 100, 100]);
  expect(p.subtasks[8].done_when.args).toMatchObject({ action: 'book_viewing' });
  expect(p.subtasks[9].done_when.args).toMatchObject({ action: 'send_message' });
  expect(p.subtasks[7].inputs.map((i) => i.from)).toEqual(['subtask:S4', 'subtask:S5', 'subtask:S7']);
  expect(p.subtasks[9].inputs.map((i) => i.from)).toEqual(['subtask:S8', 'subtask:S7']);
  expect(p.replan_triggers).toEqual(['S3.count == 0', 'S3.count < 3', 'S6.slots_on_date == 0', 'brief_changed_during_plan', 'S1.failed_after_retry']);
  expect(p.risks.length).toBe(4);
  expect(p.total_budget.timeout_ms).toBe(Math.round(21400 * 1.2));
});
test('statuses: all pending with 0 tokens; S1 done with its call id when pre-recorded', () => {
  const plain = buildPlan({ task_id: 'T1', goals: SAMPLE_GOALS })!;
  expect(plain.subtasks.every((s) => s.status === 'pending' && s.tokens_used === 0)).toBe(true);
  const p = buildPlan({ task_id: 'T1', goals: SAMPLE_GOALS, nluCall: { call_id: 'c1', tokens: 850 } })!;
  expect(p.subtasks[0]).toMatchObject({ call_ids: ['c1'] });
  expect(p.subtasks.slice(1).every((s) => s.status === 'pending')).toBe(true);
});
test('plan id can be injected', () => expect(buildPlan({ task_id: 'T1', goals: SAMPLE_GOALS, newId: () => 'abc' })!.plan_id).toBe('PL-abc'));

// ---- goal parsing / block selection ----
test('rank:N propagates to rank node, goal text and replan trigger', () => {
  const p = buildPlan({ task_id: 'T', goals: ['search', 'rank:5'] })!;
  expect(p.subtasks[3].done_when.args).toEqual({ n: 5, allow_less_if_candidates_lt: 5 });
  expect(p.subtasks[3].goal).toContain('5');
  expect(p.replan_triggers).toContain('S3.count < 5');
});
test('invalid or missing N falls back to the default shortlist size', () => {
  for (const g of ['rank', 'rank:0', 'rank:abc', 'rank:-2'])
    expect(buildPlan({ task_id: 'T', goals: ['search', g] })!.subtasks[3].done_when.args).toMatchObject({ n: DEFAULT_SHORTLIST_N });
});
test('compare without draft_message → composer writes the comparison only, no gate', () => {
  const p = buildPlan({ task_id: 'T', goals: ['search', 'rank:3', 'compare'] })!;
  expect(p.subtasks.map((s) => s.agent)).toEqual(['model:nlu', 'code:brief', 'code:search', 'code:rank', 'model:composer']);
  expect(p.subtasks[4]).toMatchObject({ id: 'S5', depends_on: ['S4'], done_when: { args: { parts: ['compare'] } } });
  expect(p.subtasks.some((s) => s.needs_confirmation)).toBe(false);
  expect(p.total_budget).toMatchObject({ model_calls: 2 });
  expect(validatePlan(p)).toEqual({ ok: true });
});
test('draft_message without book → composer then message gate, ids renumbered in order', () => {
  const p = buildPlan({ task_id: 'T', goals: ['search', 'rank:2', 'draft_message:best'] })!;
  expect(p.subtasks.map((s) => [s.id, s.agent, s.depends_on])).toEqual([
    ['S1', 'model:nlu', []], ['S2', 'code:brief', ['S1']], ['S3', 'code:search', ['S2']], ['S4', 'code:rank', ['S3']],
    ['S5', 'model:composer', ['S4']], ['S6', 'gate', ['S5']]]);
  expect(validatePlan(p)).toEqual({ ok: true });
});
test('book without distance → decide waits on slots only; no sync point', () => {
  const p = buildPlan({ task_id: 'T', goals: ['search', 'rank:3', 'book:best'] })!;
  expect(p.subtasks.map((s) => [s.id, s.agent, s.depends_on])).toEqual([
    ['S1', 'model:nlu', []], ['S2', 'code:brief', ['S1']], ['S3', 'code:search', ['S2']], ['S4', 'code:rank', ['S3']],
    ['S5', 'code:slots', ['S4']], ['S6', 'code:decide', ['S5']], ['S7', 'gate', ['S6']]]);
  expect(p.sync_points).toEqual([]);
  expect(p.total_budget.model_calls).toBe(1);
  expect(validatePlan(p)).toEqual({ ok: true });
});
test('downstream goals without rank still get a shortlist (default N)', () => {
  const p = buildPlan({ task_id: 'T', goals: ['search', 'distance:landmark'] })!;
  expect(p.subtasks.map((s) => s.agent)).toEqual(['model:nlu', 'code:brief', 'code:search', 'code:rank', 'code:geo']);
  expect(p.subtasks[3].done_when.args).toMatchObject({ n: DEFAULT_SHORTLIST_N });
});
test('book/draft of a referenced listing (no search) → no search/rank nodes, target kept', () => {
  const p = buildPlan({ task_id: 'T', goals: ['book:ref:2', 'draft_message:ref:2'] })!;
  expect(p.subtasks.map((s) => s.agent)).toEqual(['model:nlu', 'code:brief', 'code:slots', 'code:decide', 'model:composer', 'gate', 'gate']);
  expect(p.subtasks[3].done_when.args).toMatchObject({ target: 'ref:2' });
  expect(p.intent).toBe('book_draft');
  expect(validatePlan(p)).toEqual({ ok: true });
});
test('unknown and duplicate goals are ignored for the 2-goal threshold', () => {
  expect(buildPlan({ task_id: 'T', goals: ['search', 'search'] })).toBeNull();
  expect(buildPlan({ task_id: 'T', goals: ['search', 'smalltalk', ''] })).toBeNull();
  expect(buildPlan({ task_id: 'T', goals: [] })).toBeNull();
  expect(buildPlan({ task_id: 'T', goals: ['search', 'rank:3', 'rank:5'] })!.goals).toEqual(['search', 'rank:3']);
});
test('every combination of known goals yields a valid plan or null', () => {
  const pool = ['search', 'rank:4', 'distance:landmark', 'book:best', 'draft_message:best', 'compare'];
  for (let mask = 0; mask < 1 << pool.length; mask++) {
    const goals = pool.filter((_, i) => mask & (1 << i));
    const p = buildPlan({ task_id: 'T', goals });
    if (goals.length < 2) { expect(p).toBeNull(); continue; }
    expect(p).not.toBeNull();
    expect({ goals, r: validatePlan(p!) }).toEqual({ goals, r: { ok: true } });
    expect(p!.subtasks.map((s) => s.id)).toEqual(p!.subtasks.map((_, i) => `S${i + 1}`));
  }
});
test('total budget = subtask sum × 1.2 (rounded), model_calls without reserve', () => {
  const p = buildPlan({ task_id: 'T', goals: ['search', 'rank:3', 'compare'] })!;
  const sum = (k: 'input_tokens' | 'output_tokens' | 'timeout_ms') => p.subtasks.reduce((a, s) => a + s.budget[k], 0);
  expect(p.total_budget).toEqual({
    input_tokens: Math.round(sum('input_tokens') * 1.2), output_tokens: Math.round(sum('output_tokens') * 1.2),
    model_calls: 2, timeout_ms: Math.round(sum('timeout_ms') * 1.2), reserve_pct: 20,
  });
});
