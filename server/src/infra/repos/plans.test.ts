import type { Plan } from '@gofind/shared/contracts';
import { openDb } from '../db/db';
import { createPlansRepo } from './plans';

const plan = { plan_id: 'PL-1', task_id: 'T1', subtasks: [{ id: 'S1', status: 'pending', tokens_used: 0, budget: { input_tokens: 700 } }, { id: 'S2', status: 'pending', budget: {} }] } as unknown as Plan;
test('save plan, update subtasks, read back merged; latest per task', () => {
  const r = createPlansRepo(openDb(':memory:'));
  r.save(plan, 'sess', '2026-12-17T03:00:00Z');
  r.updateSubtask('PL-1', { id: 'S1', status: 'done', tokens_used: 120 } as any);
  r.updateSubtask('PL-1', { id: 'S1', status: 'done', tokens_used: 120 } as any);
  const p = r.get('PL-1')!;
  expect(p.subtasks.map((s) => [s.id, s.status, s.tokens_used])).toEqual([['S1', 'done', 120], ['S2', 'pending', 0]]);
  expect(r.latest('T1')).toBe('PL-1'); expect(r.latest('T9')).toBeNull(); expect(r.get('nope')).toBeUndefined();
  r.clear(); expect(r.get('PL-1')).toBeUndefined();
});
test('byTask lists every plan of a task in creation order', () => {
  const r = createPlansRepo(openDb(':memory:'));
  r.save(plan, null, '2026-12-17T03:00:00Z'); r.save({ ...plan, plan_id: 'PL-2' } as Plan, null, '2026-12-17T03:01:00Z');
  expect(r.byTask('T1').map((p) => p.plan_id)).toEqual(['PL-1', 'PL-2']); expect(r.byTask('T2')).toEqual([]);
});
