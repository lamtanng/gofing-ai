import { openDb } from '../db/db';
import { createAppStateRepo } from './appState';

test('get returns undefined for a missing key, set/get roundtrips JSON', () => {
  const repo = createAppStateRepo(openDb(':memory:'));
  expect(repo.get('clock')).toBeUndefined();
  repo.set('clock', { set_iso: '2026-12-17T10:00:00+07:00', set_at_real: 1 });
  expect(repo.get('clock')).toEqual({ set_iso: '2026-12-17T10:00:00+07:00', set_at_real: 1 });
});
test('set overwrites, del removes', () => {
  const repo = createAppStateRepo(openDb(':memory:'));
  repo.set('task_id', 'T1'); repo.set('task_id', 'T2');
  expect(repo.get('task_id')).toBe('T2');
  repo.del('task_id');
  expect(repo.get('task_id')).toBeUndefined();
});
