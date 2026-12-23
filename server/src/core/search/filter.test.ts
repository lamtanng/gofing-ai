import type { Brief, BriefCriterion, BriefKey, Listing } from '@gofind/shared/contracts';
import { filterListings, filterWithFallback, isStalePrice, BUDGET_RELAX_TOLERANCE } from './filter';

const NOW = new Date('2026-12-17T10:00:00+07:00');
const base: Listing = {
  id: 'X', title: 'Căn hộ 2PN', area: 'Bình Thạnh', address_hint: '', lat: 10.8012, lng: 106.7003, price_vnd: 11_500_000,
  price_updated_at: '2026-12-10', bedrooms: 2, size_m2: 62, pet_policy: 'cat_ok', description: '',
  contact: { owner_id: 'U045', name: 'Anh Minh', phone: '0901234567' }, viewing_slots: [], posted_at: '2026-12-01T08:00:00+07:00', status: 'active',
};
const mk = (id: string, over: Partial<Listing>): Listing => ({ ...base, id, ...over });
const crit = (key: BriefKey, value: unknown, status: BriefCriterion['status'] = 'confirmed'): BriefCriterion =>
  ({ key, value, status, source: 'user_message', updated_at: '2026-12-17T09:00:00+07:00', confirmed_at: '2026-12-17T09:00:00+07:00' });
const brief = (cs: BriefCriterion[]): Brief => Object.fromEntries(cs.map((c) => [c.key, c]));
const B = brief([crit('areas', ['Bình Thạnh', 'Phú Nhuận']), crit('budget_max_vnd', 12_000_000), crit('bedrooms', 2), crit('pet', 'cat')]);

const ok = mk('OK', {});
const q3 = mk('Q3', { area: 'Quận 3' });
const br3 = mk('BR3', { bedrooms: 3 });
const over = mk('OVER', { price_vnd: 12_500_000 });
const dogOnly = mk('DOG', { pet_policy: 'dog_ok' });
const rented = mk('RENTED', { status: 'rented' });
const allOk = mk('ALL', { pet_policy: 'all_ok', area: 'Q. Phú Nhuận' });
const unk = mk('UNK', { pet_policy: 'unknown' });

// ---- plan cases (verbatim) ----
test('filters area, bedrooms, budget, pet, active', () => {
  const ids = filterListings([ok, q3, br3, over, dogOnly, rented, allOk], B, NOW).map(c => c.listing.id);
  expect(ids.sort()).toEqual(['ALL', 'OK']);
});
test('stale price (>30 days) kept but budget unconfirmed', () => {
  const c = filterListings([mk('S', { price_updated_at: '2026-10-01', price_vnd: 10_000_000 })], B, NOW)[0];
  expect(c).toMatchObject({ stale_price: true, budget_status: 'unconfirmed' });
});
test('exactly 30 days is not stale', () => expect(filterListings([mk('E', { price_updated_at: '2026-11-17' })], B, NOW)[0].stale_price).toBe(false));
test('pet unknown excluded unless relaxed', () => {
  expect(filterListings([unk], B, NOW)).toHaveLength(0);
  expect(filterListings([unk], B, NOW, { includePetUnknown: true })[0].pet_unknown).toBe(true);
});

// ---- edge cases ----
test('fresh price within budget → within, labels off', () =>
  expect(filterListings([ok], B, NOW)[0]).toEqual({ listing: ok, stale_price: false, budget_status: 'within', pet_unknown: false }));

test('31 days is stale; staleness uses the +07:00 calendar day of now', () => {
  expect(isStalePrice('2026-11-16', NOW)).toBe(true);
  expect(isStalePrice('2026-11-17', NOW)).toBe(false);
  // 2026-12-17T23:30+07:00 is still the 17th in Vietnam although it is the 17th 16:30Z
  expect(isStalePrice('2026-11-17', new Date('2026-12-17T23:30:00+07:00'))).toBe(false);
  // 2026-12-18T00:30+07:00 is the 18th in Vietnam (17th in UTC) → 31 days
  expect(isStalePrice('2026-11-17', new Date('2026-12-18T00:30:00+07:00'))).toBe(true);
  expect(isStalePrice('2026-11-17T08:00:00+07:00', NOW)).toBe(false);
});

test('stale price over budget is dropped, even with tolerance', () => {
  const s = mk('S', { price_updated_at: '2026-10-01', price_vnd: 12_300_000 });
  expect(filterListings([s], B, NOW)).toHaveLength(0);
  expect(filterListings([s], B, NOW, { budgetTolerance: 0.05 })).toHaveLength(0);
});

test('stale price is never "within", even without a budget criterion', () => {
  const noBudget = brief([crit('areas', ['Bình Thạnh'])]);
  expect(filterListings([mk('S', { price_updated_at: '2026-10-01' })], noBudget, NOW)[0].budget_status).toBe('unconfirmed');
});

test('budget tolerance admits fresh listings slightly over max, labelled over', () => {
  const c = filterListings([over, mk('FAR_OVER', { price_vnd: 12_700_000 })], B, NOW, { budgetTolerance: 0.05 });
  expect(c.map((x) => [x.listing.id, x.budget_status])).toEqual([['OVER', 'over']]);
});

test('price exactly at max is within', () => expect(filterListings([mk('M', { price_vnd: 12_000_000 })], B, NOW)[0].budget_status).toBe('within'));

test('pet wish mapping', () => {
  const ls = [mk('NONE', { pet_policy: 'none' }), mk('CAT', { pet_policy: 'cat_ok' }), mk('DOG', { pet_policy: 'dog_ok' }), mk('ALL', { pet_policy: 'all_ok' }), unk];
  const ids = (pet?: string) => filterListings(ls, brief(pet ? [crit('pet', pet)] : []), NOW).map((c) => c.listing.id);
  expect(ids('cat')).toEqual(['CAT', 'ALL']);
  expect(ids('dog')).toEqual(['DOG', 'ALL']);
  expect(ids('both')).toEqual(['ALL']);
  expect(ids('none')).toEqual(['NONE', 'CAT', 'DOG', 'ALL', 'UNK']);
  expect(ids()).toEqual(['NONE', 'CAT', 'DOG', 'ALL', 'UNK']);
});

test('pet unknown label only matters when the user has a pet', () =>
  expect(filterListings([unk], brief([crit('pet', 'none')]), NOW)[0].pet_unknown).toBe(false));

test('area spelled differently in data still matches (Review Focus 1)', () => {
  const ls = [mk('A', { area: 'Q. Bình Thạnh' }), mk('B', { area: 'Binh Thanh' }), mk('C', { area: 'quận bình thạnh' }), mk('D', { area: 'Bình Tân' })];
  expect(filterListings(ls, B, NOW).map((c) => c.listing.id)).toEqual(['A', 'B', 'C']);
});

test('status is compared case-insensitively', () => expect(filterListings([mk('UP', { status: 'Active' })], B, NOW)).toHaveLength(1));

test('missing criteria do not filter; missing status is ignored', () => {
  const ls = [ok, q3, br3, over];
  expect(filterListings(ls, {}, NOW)).toHaveLength(4);
  expect(filterListings(ls, brief([crit('areas', ['Quận 3'], 'missing'), crit('bedrooms', 3, 'missing')]), NOW)).toHaveLength(4);
});

test('inferred and stale criteria are still used for search', () => {
  expect(filterListings([ok, q3], brief([crit('areas', ['Quận 3'], 'inferred')]), NOW).map((c) => c.listing.id)).toEqual(['Q3']);
  expect(filterListings([ok, br3], brief([crit('bedrooms', 3, 'stale')]), NOW).map((c) => c.listing.id)).toEqual(['BR3']);
});

test('areas given as a single string also work', () =>
  expect(filterListings([ok, q3], brief([crit('areas', 'quận 3')]), NOW).map((c) => c.listing.id)).toEqual(['Q3']));

test('size_min_m2 filters smaller listings', () =>
  expect(filterListings([ok, mk('BIG', { size_m2: 80 })], brief([crit('size_min_m2', 70)]), NOW).map((c) => c.listing.id)).toEqual(['BIG']));

test('budget_min is not a filter (cheaper is never worse for the renter)', () =>
  expect(filterListings([mk('CHEAP', { price_vnd: 5_000_000 })], brief([crit('budget_min_vnd', 8_000_000), crit('budget_max_vnd', 12_000_000)]), NOW)).toHaveLength(1));

test('input order is preserved', () => expect(filterListings([allOk, ok], B, NOW).map((c) => c.listing.id)).toEqual(['ALL', 'OK']));

// ---- fallback (design §7: pet unknown only added when < 3 results; budget +5% only when 0) ----
test('fallback: ≥ 3 strict results → no pet unknown added', () => {
  const r = filterWithFallback([mk('A', {}), mk('B', {}), mk('C', {}), unk], B, NOW);
  expect(r.candidates.map((c) => c.listing.id)).toEqual(['A', 'B', 'C']);
  expect(r.relaxed).toEqual([]);
});

test('fallback: < 3 strict results → pet unknown added with label', () => {
  const r = filterWithFallback([ok, unk], B, NOW);
  expect(r.candidates.map((c) => [c.listing.id, c.pet_unknown])).toEqual([['OK', false], ['UNK', true]]);
  expect(r.relaxed).toEqual(['pet_unknown']);
});

test('fallback: no pet wish → nothing to relax', () => {
  const r = filterWithFallback([unk], brief([crit('areas', ['Bình Thạnh'])]), NOW);
  expect(r.candidates[0].pet_unknown).toBe(false);
  expect(r.relaxed).toEqual([]);
});

test('fallback: 0 results → budget tolerance, labelled over', () => {
  expect(BUDGET_RELAX_TOLERANCE).toBe(0.05);
  const r = filterWithFallback([over, q3], B, NOW);
  expect(r.candidates.map((c) => [c.listing.id, c.budget_status])).toEqual([['OVER', 'over']]);
  expect(r.relaxed).toEqual(['budget_tolerance']);
});

test('fallback: nothing at all → empty, no relaxation claimed', () => {
  const r = filterWithFallback([q3], B, NOW);
  expect(r).toEqual({ candidates: [], relaxed: [] });
});

test('fallback: both relaxations at once are both reported', () => {
  const r = filterWithFallback([mk('OU', { price_vnd: 12_300_000, pet_policy: 'unknown' })], B, NOW);
  expect(r.candidates.map((c) => [c.listing.id, c.budget_status, c.pet_unknown])).toEqual([['OU', 'over', true]]);
  expect(r.relaxed).toEqual(['pet_unknown', 'budget_tolerance']);
});

test('without a budget nothing is "within" it', () => {
  for (const b of [brief([]), brief([crit('areas', ['Bình Thạnh'])])]) expect(filterListings([ok], b, NOW)[0].budget_status).toBe('unconfirmed');
});
