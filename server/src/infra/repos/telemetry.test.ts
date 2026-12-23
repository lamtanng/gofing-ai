import type { LlmCallRecord } from '@gofind/shared/contracts';
import { openDb } from '../db/db';
import { createTelemetry, DEFAULT_TASK_ID } from './telemetry';

const rec = (over: Partial<LlmCallRecord> = {}): LlmCallRecord => ({
  call_id: 'c1', run_id: 'r', task_id: 'T1', turn: 1, agent: 'nlu', subtask_id: null, purpose: 'nlu',
  input_tokens: 10, cached_input_tokens: 0, output_tokens: 5, usage_source: 'provider', retry_of: null,
  latency_ms: 12, model: 'm', status: 'ok', ...over,
});
const fixedNow = () => new Date('2026-12-17T03:00:00.000Z');

test('ctx defaults: stable run id, default task id, turn 0', () => {
  const db = openDb(':memory:');
  const t = createTelemetry(db, { now: fixedNow });
  const c = t.ctx();
  expect(c.task_id).toBe(DEFAULT_TASK_ID); expect(c.turn).toBe(0);
  expect(c.run_id).toMatch(/\S/);
  expect(t.ctx().run_id).toBe(c.run_id);
  expect(createTelemetry(db).ctx().run_id).toBe(c.run_id); // survives restart (same DB)
});
test('record → calls roundtrip with nulls and insertion order', () => {
  const t = createTelemetry(openDb(':memory:'), { now: fixedNow });
  t.record(rec({ call_id: 'b', subtask_id: 'S1' }));
  t.record(rec({ call_id: 'a', retry_of: 'b', status: 'error', usage_source: 'estimated', task_id: 'T2' }));
  expect(t.calls()).toEqual([
    { ...rec({ call_id: 'b', subtask_id: 'S1' }), at: '2026-12-17T03:00:00.000Z' },
    { ...rec({ call_id: 'a', retry_of: 'b', status: 'error', usage_source: 'estimated', task_id: 'T2' }), at: '2026-12-17T03:00:00.000Z' },
  ]);
  expect(t.calls('T2').map((c) => c.call_id)).toEqual(['a']);
});
test('setTask tags context; turns count per task', () => {
  const t = createTelemetry(openDb(':memory:'), { now: fixedNow });
  expect(t.nextTurn()).toBe(1); expect(t.nextTurn()).toBe(2);
  expect(t.ctx().turn).toBe(2);
  t.setTask('T7');
  expect(t.ctx()).toMatchObject({ task_id: 'T7', turn: 0 });
  expect(t.nextTurn()).toBe(1);
  t.setTask(DEFAULT_TASK_ID);
  expect(t.ctx().turn).toBe(2);
});
test('setTask rejects empty ids', () => {
  const t = createTelemetry(openDb(':memory:'));
  expect(() => t.setTask('  ')).toThrow();
});
test('finishTurn writes duration of the current turn; durationMs sums turns of a task', () => {
  const t = createTelemetry(openDb(':memory:'), { now: fixedNow });
  t.finishTurn(99); // no turn yet → no-op
  t.nextTurn(); t.finishTurn(120.4);
  t.nextTurn(); t.finishTurn(30);
  t.setTask('T9'); t.nextTurn(); t.finishTurn(5);
  expect(t.durationMs(DEFAULT_TASK_ID)).toBe(150);
  expect(t.durationMs('T9')).toBe(5);
  expect(t.durationMs('nope')).toBe(0);
});
test('cache hits are counted per task (and in total), not as calls', () => {
  const t = createTelemetry(openDb(':memory:'));
  t.cacheHit('nlu'); t.cacheHit('composer');
  t.setTask('T2'); t.cacheHit('nlu');
  expect(t.cacheHits(DEFAULT_TASK_ID)).toBe(2);
  expect(t.cacheHits('T2')).toBe(1);
  expect(t.cacheHits()).toBe(3);
  expect(t.calls()).toEqual([]);
});
test('taskIds lists tasks seen in calls or turns, in first-seen order', () => {
  const t = createTelemetry(openDb(':memory:'));
  t.record(rec({ call_id: 'x', task_id: 'T3' }));
  t.setTask('T4'); t.nextTurn();
  t.record(rec({ call_id: 'y', task_id: 'T3' }));
  expect(t.taskIds()).toEqual(['T3', 'T4']);
});
