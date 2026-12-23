// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import type { LlmCallRecord, Plan, Subtask } from '@gofind/shared/contracts';
import { mockApi, renderWithApi } from '../test/utils';
import { PlanLog } from './PlanLog';

const subtask = (id: string, status: Subtask['status'], used: number, budget: number): Subtask => ({
  id, goal: `Mục tiêu ${id}`, agent: 'code:test', allowed_tools: [], inputs: [], output_schema: {}, depends_on: [],
  done_when: { check: 'x', args: {} }, budget: { input_tokens: budget, output_tokens: 0, model_calls: 0, timeout_ms: 1 },
  needs_confirmation: false, on_failure: { max_retries: 0, fallback: '', replan_if: [] }, status, tokens_used: used,
});
const plan = (status: Subtask['status']): Plan => ({
  plan_id: 'PL-1', task_id: 'T', intent: 'search', goals: [], parallel_groups: [], sync_points: [], risks: [], replan_triggers: [],
  total_budget: { input_tokens: 0, output_tokens: 0, model_calls: 0, timeout_ms: 0, reserve_pct: 20 },
  on_budget_pressure: { at_80_pct: '', at_100_pct: '' },
  subtasks: [subtask('S1', status, 50, 200), subtask('S2', 'waiting_confirmation', 0, 0)],
});
const call = (id: string, turn: number, agent: string, input: number, output: number): LlmCallRecord => ({
  call_id: id, run_id: 'R', task_id: 'TK', model: 'm', status: 'ok', turn, agent, subtask_id: null, purpose: 'p', input_tokens: input,
  cached_input_tokens: 0, output_tokens: output, usage_source: 'mock', retry_of: null, latency_ms: 12,
});

test('lists the latest plan with status and token progress, calls, totals, audit and export', async () => {
  const api = mockApi({
    getLog: () => ({ latest_plan_id: 'PL-1', calls: [call('c1', 1, 'nlu', 100, 10), call('c2', 2, 'composer', 200, 20)] }),
    getPlan: () => plan('done'),
    getAudit: () => [{ id: 1, at: '2026-01-02T03:04:00Z', actor_json: '{"role":"renter","user_id":"u"}', action: 'book_viewing', confirmation_id: 'CF-1', event: 'create', reason: null, params_json: null }],
  });
  renderWithApi(<PlanLog />, api);
  expect(await screen.findByText('Mục tiêu S1')).toBeTruthy();
  expect(api.getPlan).toHaveBeenCalledWith('PL-1');
  expect(screen.getByText('50 / 200')).toBeTruthy();
  expect(screen.getByRole('progressbar', { name: 'S1' }).getAttribute('value')).toBe('50');
  expect(screen.getByText('Chờ xác nhận')).toBeTruthy();
  const totals = within(screen.getByRole('table', { name: 'Tổng token' }));
  expect(totals.getByRole('row', { name: /Task TK/ }).textContent).toBe('Task TK230030330');
  expect(totals.getByRole('row', { name: /Lượt 2/ }).textContent).toContain('220');
  expect(totals.getByRole('row', { name: /Agent nlu/ }).textContent).toContain('110');
  expect(screen.getByText('renter')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Xuất JSON' }).getAttribute('href')).toBe('/api/log/export');
});

test('keeps refetching while a subtask is running, then stops', async () => {
  let n = 0;
  const api = mockApi({ getLog: () => ({ latest_plan_id: 'PL-1', calls: [] }), getPlan: () => plan(n++ === 0 ? 'running' : 'done') });
  renderWithApi(<PlanLog />, api);
  await waitFor(() => expect(api.getPlan).toHaveBeenCalledTimes(2), { timeout: 3000 });
  await new Promise((r) => setTimeout(r, 1300));
  expect(api.getPlan).toHaveBeenCalledTimes(2);
}, 10000);

test('without a plan it says so', async () => {
  const api = mockApi();
  renderWithApi(<PlanLog />, api);
  expect(await screen.findByText(/Chưa có kế hoạch/)).toBeTruthy();
  expect(api.getPlan).not.toHaveBeenCalled();
});
test('a failed model call shows its error code', async () => {
  const api = mockApi({ getLog: () => ({ latest_plan_id: null, calls: [{ ...call('c1', 1, 'nlu', 100, 0), status: 'error', error_code: 'http_503' }] }), getAudit: () => [] });
  renderWithApi(<PlanLog />, api);
  expect(await screen.findByText(/lỗi http_503/)).toBeTruthy();
});

test('the plan opens with its total against the budget, and each step says what it waits for', async () => {
  const p = plan('done');
  p.total_budget = { ...p.total_budget, input_tokens: 240, output_tokens: 60 };
  p.subtasks[1] = { ...p.subtasks[1]!, depends_on: ['S1'] };
  renderWithApi(<PlanLog />, mockApi({ getLog: () => ({ latest_plan_id: 'PL-1', calls: [] }), getPlan: () => p }));
  expect(await screen.findByText('50 / 300 token')).toBeTruthy();
  expect(screen.getByText('1 / 2 bước xong')).toBeTruthy();
  expect(screen.getByRole('row', { name: /Mục tiêu S2/ }).textContent).toContain('sau S1');
  expect(screen.queryByRole('progressbar', { name: 'S2' })).toBeNull(); // a code step has no token budget
});
