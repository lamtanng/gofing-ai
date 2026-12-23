import type { Brief, BriefKey } from '@gofind/shared/contracts';
import { applyPatch, confirmCriterion, removeCriterion, refreshStale, resolveConflict, STALE_AFTER_MS } from './stateMachine';
import { briefSummary } from './summary';

const NOW = new Date('2026-12-17T10:00:00+07:00');
const LATER = new Date(NOW.getTime() + 3600e3);
const ex = (key: BriefKey, value: unknown) => ({ key, value, mode: 'explicit', source: 'user_message' }) as const;
/** The user said something, but the value is only a reading of it ("chục triệu"). */
const guess = (key: BriefKey, value: unknown) => ({ ...ex(key, value), guess: true }) as const;
const inf = (key: BriefKey, value: unknown) => ({ key, value, mode: 'inferred', source: 'inferred_from:m1' }) as const;

const confirmed12 = applyPatch({}, [ex('budget_max_vnd', 12e6)], NOW).brief;
const conflicted = applyPatch(confirmed12, [guess('budget_max_vnd', 15e6)], NOW).brief;
const fullBrief = applyPatch({}, [
  ex('areas', ['Bình Thạnh', 'Phú Nhuận']), ex('budget_max_vnd', 12e6), ex('bedrooms', 2), ex('pet', 'cat'), inf('landmark', 'P01'),
], NOW).brief;

// --- plan cases ---
test('explicit → confirmed with confirmed_at', () =>
  expect(applyPatch({}, [ex('bedrooms', 2)], NOW).brief.bedrooms).toMatchObject({ status: 'confirmed', confirmed_at: NOW.toISOString() }));
test('inferred stays inferred even if repeated', () => {
  let b = applyPatch({}, [inf('landmark', 'P01')], NOW).brief;
  b = applyPatch(b, [inf('landmark', 'P01')], NOW).brief;
  expect(b.landmark!.status).toBe('inferred');
});
test('explicit overrides inferred without conflict', () => {
  const b = applyPatch(applyPatch({}, [inf('bedrooms', 1)], NOW).brief, [ex('bedrooms', 2)], NOW);
  expect(b.conflicts).toEqual([]);
  expect(b.brief.bedrooms).toMatchObject({ value: 2, status: 'confirmed' });
});
test('the value stated last wins over a confirmed one, for every criterion; the old value is reported', () => {
  for (const [key, old, now] of [['budget_max_vnd', 12e6, 15e6], ['areas', ['Bình Thạnh'], ['Gò Vấp']], ['bedrooms', 2, 3], ['pet', 'cat', 'dog'], ['size_min_m2', 50, 60],
    ['viewing_date', '2026-12-19', '2026-12-20'], ['viewing_time', '10:00', '15:00']] as [BriefKey, unknown, unknown][]) {
    const r = applyPatch(applyPatch({}, [ex(key, old)], NOW).brief, [ex(key, now)], LATER);
    expect(r).toMatchObject({ changed: [key], conflicts: [], replaced: [{ key, from: old }] });
    expect(r.brief[key]).toMatchObject({ value: now, status: 'confirmed', confirmed_at: LATER.toISOString() });
  }
});
test('nothing is reported as replaced when there was no saved value, it is the same, or it was picked in a control', () => {
  expect(applyPatch({}, [ex('bedrooms', 2)], NOW).replaced).toEqual([]);
  expect(applyPatch(confirmed12, [ex('budget_max_vnd', 12e6)], LATER).replaced).toEqual([]);
  expect(applyPatch(confirmed12, [{ ...ex('budget_max_vnd', 15e6), source: 'quick_reply' }], LATER).replaced).toEqual([]);
});
test('a guessed value vs confirmed → conflict, confirmed value kept', () => {
  const b = applyPatch(confirmed12, [guess('budget_max_vnd', 15e6)], NOW);
  expect(b.conflicts).toEqual(['budget_max_vnd']);
  expect(b.brief.budget_max_vnd).toMatchObject({ value: 12e6, pending_conflict: { value: 15e6 } });
});
test('resolve conflict', () => {
  const c = resolveConflict(conflicted, 'budget_max_vnd', 'new', NOW).budget_max_vnd!;
  expect(c).toMatchObject({ value: 15e6, status: 'confirmed' });
  expect(c.pending_conflict).toBeUndefined();
});
test('same value again → no conflict, no change', () => {
  const r = applyPatch(confirmed12, [ex('budget_max_vnd', 12e6)], LATER);
  expect(r.conflicts).toEqual([]);
  expect(r.changed).toEqual([]);
  expect(r.brief).toEqual(confirmed12);
});
test('stale after 14 days', () => {
  const later = new Date(NOW.getTime() + 15 * 86400e3);
  expect(refreshStale(confirmed12, later).budget_max_vnd!.status).toBe('stale');
});
test('summary is compact', () =>
  expect(briefSummary(fullBrief)).toBe('areas=Bình Thạnh|Phú Nhuận(c); budget_max=12tr(c); br=2(c); pet=cat(c); landmark=P01(i)'));

// --- edge cases ---
test('inferred never overrides or conflicts with a confirmed value', () => {
  const r = applyPatch(confirmed12, [inf('budget_max_vnd', 10e6)], LATER);
  expect(r).toMatchObject({ changed: [], conflicts: [] });
  expect(r.brief.budget_max_vnd).toMatchObject({ value: 12e6, status: 'confirmed' });
  expect(r.brief.budget_max_vnd!.pending_conflict).toBeUndefined();
});
test('inferred overwrites inferred with a new value, still inferred', () => {
  const b = applyPatch(applyPatch({}, [inf('landmark', 'P01')], NOW).brief, [inf('landmark', 'P02')], LATER);
  expect(b.changed).toEqual(['landmark']);
  expect(b.brief.landmark).toMatchObject({ value: 'P02', status: 'inferred', updated_at: LATER.toISOString() });
  expect(b.brief.landmark!.confirmed_at).toBeUndefined();
});
test('repeated inferred same value → no change reported', () => {
  const b = applyPatch({}, [inf('landmark', 'P01')], NOW).brief;
  expect(applyPatch(b, [inf('landmark', 'P01')], LATER).changed).toEqual([]);
});
test('areas compared as a set: same areas in another order is not a conflict', () => {
  const r = applyPatch(fullBrief, [ex('areas', ['Phú Nhuận', 'Bình Thạnh'])], LATER);
  expect(r).toMatchObject({ changed: [], conflicts: [] });
});
test('conflict keeps raw and timestamp of the new value; a later value replaces the pending one', () => {
  const r1 = applyPatch(confirmed12, [{ ...guess('budget_max_vnd', 15e6), raw: '15 củ' }], LATER);
  expect(r1.brief.budget_max_vnd!.pending_conflict).toEqual({ value: 15e6, raw: '15 củ', at: LATER.toISOString() });
  const r2 = applyPatch(r1.brief, [guess('budget_max_vnd', 14e6)], LATER);
  expect(r2.conflicts).toEqual(['budget_max_vnd']);
  expect(r2.brief.budget_max_vnd).toMatchObject({ value: 12e6, pending_conflict: { value: 14e6 } });
});
test('repeating the confirmed value while a conflict is pending resolves it to the old value', () => {
  const r = applyPatch(conflicted, [ex('budget_max_vnd', 12e6)], LATER);
  expect(r.changed).toEqual(['budget_max_vnd']);
  expect(r.conflicts).toEqual([]);
  expect(r.brief.budget_max_vnd!.pending_conflict).toBeUndefined();
});
test('brief editor / quick reply overwrite a confirmed value directly (no conflict)', () => {
  for (const source of ['brief_editor', 'quick_reply']) {
    const r = applyPatch(confirmed12, [{ key: 'budget_max_vnd', value: 15e6, mode: 'explicit', source }], LATER);
    expect(r.conflicts).toEqual([]);
    expect(r.brief.budget_max_vnd).toMatchObject({ value: 15e6, status: 'confirmed', source, confirmed_at: LATER.toISOString() });
  }
});
test('explicit new value on a stale criterion replaces it (fresh statement, no conflict)', () => {
  const stale = refreshStale(confirmed12, new Date(NOW.getTime() + 15 * 86400e3));
  const at = new Date(NOW.getTime() + 16 * 86400e3);
  const r = applyPatch(stale, [ex('budget_max_vnd', 15e6)], at);
  expect(r.conflicts).toEqual([]);
  expect(r.brief.budget_max_vnd).toMatchObject({ value: 15e6, status: 'confirmed', confirmed_at: at.toISOString() });
});
test('explicit same value on a stale criterion re-confirms it', () => {
  const stale = refreshStale(confirmed12, new Date(NOW.getTime() + 15 * 86400e3));
  const at = new Date(NOW.getTime() + 16 * 86400e3);
  const r = applyPatch(stale, [ex('budget_max_vnd', 12e6)], at);
  expect(r.changed).toEqual(['budget_max_vnd']);
  expect(r.brief.budget_max_vnd).toMatchObject({ status: 'confirmed', confirmed_at: at.toISOString() });
});
test('exactly 14 days is not stale; inferred is never marked stale', () => {
  const at14 = new Date(NOW.getTime() + STALE_AFTER_MS);
  expect(refreshStale(fullBrief, at14).budget_max_vnd!.status).toBe('confirmed');
  expect(refreshStale(fullBrief, new Date(NOW.getTime() + 30 * 86400e3)).landmark!.status).toBe('inferred');
});
test('confirmCriterion: inferred or stale → confirmed; missing → unchanged', () => {
  expect(confirmCriterion(fullBrief, 'landmark', LATER).landmark).toMatchObject({ status: 'confirmed', confirmed_at: LATER.toISOString() });
  const stale = refreshStale(confirmed12, new Date(NOW.getTime() + 15 * 86400e3));
  expect(confirmCriterion(stale, 'budget_max_vnd', LATER).budget_max_vnd!.status).toBe('confirmed');
  expect(confirmCriterion({}, 'bedrooms', LATER)).toEqual({});
});
test('resolveConflict old keeps value, re-confirms, clears pending; no pending → unchanged', () => {
  const c = resolveConflict(conflicted, 'budget_max_vnd', 'old', LATER).budget_max_vnd!;
  expect(c).toMatchObject({ value: 12e6, status: 'confirmed', confirmed_at: LATER.toISOString() });
  expect(c.pending_conflict).toBeUndefined();
  expect(resolveConflict(confirmed12, 'budget_max_vnd', 'new', LATER)).toBe(confirmed12);
});
test('removeCriterion drops the key', () => {
  const b = removeCriterion(fullBrief, 'pet');
  expect(b.pet).toBeUndefined();
  expect(Object.keys(b)).not.toContain('pet');
  expect(fullBrief.pet).toBeDefined();
});
test('pure: input brief is never mutated', () => {
  const snapshot = JSON.stringify(conflicted);
  applyPatch(conflicted, [ex('budget_max_vnd', 9e6), ex('bedrooms', 3)], LATER);
  resolveConflict(conflicted, 'budget_max_vnd', 'new', LATER);
  refreshStale(conflicted, new Date(NOW.getTime() + 20 * 86400e3));
  expect(JSON.stringify(conflicted)).toBe(snapshot);
});
test('summary: stale marker, missing omitted, money in tr/k, time range, empty brief', () => {
  const b: Brief = {
    ...refreshStale(applyPatch({}, [ex('budget_min_vnd', 8_500_000)], NOW).brief, new Date(NOW.getTime() + 15 * 86400e3)),
    ...applyPatch({}, [ex('size_min_m2', 50), ex('viewing_date', '2026-12-19'), ex('viewing_time', ['13:00', '18:00'])], NOW).brief,
    bedrooms: { key: 'bedrooms', value: null, status: 'missing', source: 'default', updated_at: NOW.toISOString() },
  };
  expect(briefSummary(b)).toBe('budget_min=8.5tr(s); size_min=50m2(c); date=2026-12-19(c); time=13:00-18:00(c)');
  expect(briefSummary({})).toBe('');
});
test('two amounts on the table: both are kept with the question, any of the three can be chosen', () => {
  const r = applyPatch(confirmed12, [{ ...guess('budget_max_vnd', 13e6), alt: 10e6 }], LATER);
  expect(r.brief.budget_max_vnd).toMatchObject({ value: 12e6, pending_conflict: { value: 13e6, alt: 10e6 } });
  for (const [choice, value] of [['alt', 10e6], ['new', 13e6], ['old', 12e6]] as const) expect(resolveConflict(r.brief, 'budget_max_vnd', choice, LATER).budget_max_vnd).toMatchObject({ value, status: 'confirmed' });
});
