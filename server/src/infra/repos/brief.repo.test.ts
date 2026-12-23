import type { Brief } from '@gofind/shared/contracts';
import { openDb } from '../db/db';
import { createBriefRepo } from './brief';

const NOW = '2026-12-17T03:00:00.000Z';
const fullBrief: Brief = {
  areas: { key: 'areas', value: ['Bình Thạnh', 'Phú Nhuận'], status: 'confirmed', source: 'user_message', confirmed_at: NOW, updated_at: NOW, raw: 'BT hoặc PN' },
  budget_max_vnd: {
    key: 'budget_max_vnd', value: 12_000_000, status: 'confirmed', source: 'user_message', confirmed_at: NOW, updated_at: NOW,
    pending_conflict: { value: 15_000_000, raw: '15 củ', at: NOW },
  },
  bedrooms: { key: 'bedrooms', value: 2, status: 'confirmed', source: 'quick_reply', confirmed_at: NOW, updated_at: NOW },
  pet: { key: 'pet', value: 'cat', status: 'stale', source: 'user_message', confirmed_at: NOW, updated_at: NOW },
  landmark: { key: 'landmark', value: 'P01', status: 'inferred', source: 'inferred_from:m1', updated_at: NOW },
};

test('repo roundtrip persists across new session', () => {
  const db = openDb(':memory:');
  createBriefRepo(db).save('R1', fullBrief);
  const repo = createBriefRepo(db); // a fresh repo instance = new session / restart
  expect(repo.load('R1')).toEqual(fullBrief);
});
test('load of an unknown user is an empty brief; users are isolated', () => {
  const repo = createBriefRepo(openDb(':memory:'));
  repo.save('R1', fullBrief);
  expect(repo.load('R2')).toEqual({});
});
test('save replaces: removed criteria disappear', () => {
  const repo = createBriefRepo(openDb(':memory:'));
  repo.save('R1', fullBrief);
  const { pet: _p, landmark: _l, ...rest } = fullBrief;
  repo.save('R1', rest);
  expect(Object.keys(repo.load('R1')).sort()).toEqual(['areas', 'bedrooms', 'budget_max_vnd']);
});
test('optional fields are absent (not null) after load', () => {
  const repo = createBriefRepo(openDb(':memory:'));
  repo.save('R1', { landmark: fullBrief.landmark });
  const l = repo.load('R1').landmark!;
  expect(Object.keys(l).sort()).toEqual(['key', 'source', 'status', 'updated_at', 'value']);
});
test('user state: record search merges seen ids and sets last_search_at', () => {
  const repo = createBriefRepo(openDb(':memory:'));
  expect(repo.getState('R1')).toEqual({ seen_ids: [], last_search_at: null });
  repo.recordSearch('R1', ['B', 'A'], NOW);
  repo.recordSearch('R1', ['A', 'C'], '2026-12-18T03:00:00.000Z');
  expect(repo.getState('R1')).toEqual({ seen_ids: ['A', 'B', 'C'], last_search_at: '2026-12-18T03:00:00.000Z' });
});
test('clear wipes brief and user state of that user only', () => {
  const repo = createBriefRepo(openDb(':memory:'));
  repo.save('R1', fullBrief); repo.save('R2', fullBrief);
  repo.recordSearch('R1', ['A'], NOW); repo.recordSearch('R2', ['A'], NOW);
  repo.clear('R1');
  expect(repo.load('R1')).toEqual({});
  expect(repo.getState('R1')).toEqual({ seen_ids: [], last_search_at: null });
  expect(repo.load('R2')).toEqual(fullBrief);
  expect(repo.getState('R2').seen_ids).toEqual(['A']);
});
test('clearSeenAll (import replace) drops seen ids for everyone but keeps briefs', () => {
  const repo = createBriefRepo(openDb(':memory:'));
  repo.save('R1', fullBrief);
  repo.recordSearch('R1', ['A'], NOW);
  repo.clearSeenAll();
  expect(repo.getState('R1').seen_ids).toEqual([]);
  expect(repo.load('R1')).toEqual(fullBrief);
});
test('save is atomic: a failing write keeps the previous brief', () => {
  const repo = createBriefRepo(openDb(':memory:'));
  repo.save('R1', fullBrief);
  const bad = { bedrooms: { ...fullBrief.bedrooms!, updated_at: null as unknown as string } }; // NOT NULL violation
  expect(() => repo.save('R1', bad)).toThrow();
  expect(repo.load('R1')).toEqual(fullBrief);
});
test('known ids: the listings that existed at the last search; replaced each time, null before any search', () => {
  const repo = createBriefRepo(openDb(':memory:'));
  expect(repo.knownIds('R1')).toBeNull();
  repo.recordSearch('R1', ['A'], NOW, ['A', 'B']); repo.recordSearch('R1', [], NOW, ['B', 'C']);
  expect(repo.knownIds('R1')).toEqual(['B', 'C']);
  repo.recordSearch('R1', ['C'], NOW); expect(repo.knownIds('R1')).toEqual(['B', 'C']);
  repo.clearSeenAll(); expect(repo.knownIds('R1')).toEqual([]); // import replace: the whole stock is new
  repo.clear('R1'); expect(repo.knownIds('R1')).toBeNull();
});
