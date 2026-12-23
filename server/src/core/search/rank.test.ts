import type { Brief, BriefCriterion, BriefKey, Listing, Place } from '@gofind/shared/contracts';
import { filterListings, type Candidate } from './filter';
import { rankCandidates, PENALTIES, WEIGHTS_NO_LANDMARK, WEIGHTS_WITH_LANDMARK } from './rank';

const NOW = new Date('2026-12-17T10:00:00+07:00');
const P01: Place = { id: 'P01', name: 'Chợ Bến Thành', aliases: ['quận 1', 'q1', 'trung tâm'], lat: 10.7725, lng: 106.698 };
const base: Listing = {
  id: 'X', title: 'Căn hộ 2PN', area: 'Bình Thạnh', address_hint: '', lat: 10.8012, lng: 106.7003, price_vnd: 11_500_000,
  price_updated_at: '2026-12-10', bedrooms: 2, size_m2: 62, pet_policy: 'cat_ok', description: '',
  contact: { owner_id: 'U045', name: 'Anh Minh', phone: '0901234567' }, viewing_slots: [], posted_at: '2026-12-01T08:00:00+07:00', status: 'active',
};
const mk = (id: string, over: Partial<Listing>): Listing => ({ ...base, id, ...over });
const crit = (key: BriefKey, value: unknown): BriefCriterion =>
  ({ key, value, status: 'confirmed', source: 'user_message', updated_at: '2026-12-17T09:00:00+07:00', confirmed_at: '2026-12-17T09:00:00+07:00' });
const B: Brief = Object.fromEntries([crit('areas', ['Bình Thạnh', 'Phú Nhuận']), crit('budget_max_vnd', 12_000_000), crit('bedrooms', 2), crit('pet', 'cat')].map((c) => [c.key, c]));
const cand = (l: Listing, over: Partial<Candidate> = {}): Candidate => ({ listing: l, stale_price: false, budget_status: 'within', pet_unknown: false, ...over });

const fresh = mk('FRESH', {});
const staleTwin = mk('STALE', { price_updated_at: '2026-10-01' });
const cheapNear = mk('CHEAPNEAR', { price_vnd: 10_000_000, lat: 10.79, lng: 106.70, size_m2: 70, posted_at: '2026-12-15T08:00:00+07:00' });
const pricyFar = mk('PRICYFAR', { price_vnd: 11_900_000, lat: 10.82, lng: 106.72, size_m2: 55, posted_at: '2026-11-20T08:00:00+07:00' });

// ---- plan cases (verbatim) ----
test('stale ranks below otherwise-equal fresh listing', () => {
  const r = rankCandidates(filterListings([fresh, staleTwin], B, NOW), P01);
  expect(r.map(x => x.listing.id)).toEqual(['FRESH', 'STALE']);
});
test('weights with landmark: 0.40 price 0.30 dist 0.15 size 0.15 fresh; penalties stale -0.15, pet unknown -0.20', () => {
  const [best] = rankCandidates(filterListings([cheapNear, pricyFar], B, NOW), P01);
  expect(best.listing.id).toBe('CHEAPNEAR'); expect(best.score).toBeCloseTo(1.0, 5);
  expect(best.distance).toMatchObject({ place_id: 'P01' });
});

// ---- edge cases ----
test('weights and penalties are the published ones (§17.3)', () => {
  expect(WEIGHTS_WITH_LANDMARK).toEqual({ price: 0.40, dist: 0.30, size: 0.15, fresh: 0.15 });
  expect(WEIGHTS_NO_LANDMARK).toEqual({ price: 0.55, size: 0.25, fresh: 0.20 });
  expect(PENALTIES).toEqual({ stale: -0.15, pet_unknown: -0.20 });
});

test('worst on every axis scores 0, parts are exposed', () => {
  const [, worst] = rankCandidates([cand(cheapNear), cand(pricyFar)], P01);
  expect(worst.listing.id).toBe('PRICYFAR');
  expect(worst.score).toBeCloseTo(0, 5);
  expect(worst.parts).toEqual({ price: 0, dist: 0, size: 0, fresh: 0, stale: 0, pet_unknown: 0 });
});

test('stale and pet-unknown penalties are applied and shown', () => {
  const r = rankCandidates([cand(fresh, { stale_price: true, pet_unknown: true })], P01);
  expect(r[0].score).toBeCloseTo(1 - 0.15 - 0.20, 5);
  expect(r[0].parts).toMatchObject({ stale: -0.15, pet_unknown: -0.2 });
});

test('single candidate → every part = 1', () => {
  const [r] = rankCandidates([cand(fresh)], P01);
  expect(r.parts).toEqual({ price: 1, dist: 1, size: 1, fresh: 1, stale: 0, pet_unknown: 0 });
  expect(r.score).toBeCloseTo(1, 5);
});

test('no landmark: 0.55 price, 0.25 size, 0.20 fresh, no distance', () => {
  // cheap but small and old vs pricey but big and new
  const a = mk('A', { price_vnd: 9_000_000, size_m2: 50, posted_at: '2026-11-01T00:00:00+07:00' });
  const b = mk('B', { price_vnd: 12_000_000, size_m2: 80, posted_at: '2026-12-15T00:00:00+07:00' });
  const r = rankCandidates([cand(a), cand(b)]);
  expect(r.map((x) => [x.listing.id, x.score])).toEqual([['A', 0.55], ['B', 0.45]]);
  expect(r[0].distance).toBeUndefined();
  expect(r[0].parts).not.toHaveProperty('dist');
});

test('distance is the estimated route to the landmark', () => {
  const [r] = rankCandidates([cand(fresh)], P01);
  expect(r.distance).toEqual({ km: 4.2, minutes: 13, place_id: 'P01' });
});

test('distance matters with a landmark: nearer wins when all else equal', () => {
  const near = mk('NEAR', { lat: 10.78, lng: 106.70 });
  const far = mk('FAR', { lat: 10.83, lng: 106.72 });
  expect(rankCandidates([cand(far), cand(near)], P01).map((x) => x.listing.id)).toEqual(['NEAR', 'FAR']);
  // without a landmark they tie → id order
  expect(rankCandidates([cand(near), cand(far)]).map((x) => x.listing.id)).toEqual(['FAR', 'NEAR']);
});

test('ties: lower price first, then id', () => {
  // identical listings → id order
  expect(rankCandidates([cand(mk('X2', {})), cand(mk('X1', {}))]).map((r) => r.listing.id)).toEqual(['X1', 'X2']);
  // exact tie with a landmark: cheap = 0.40·1 = 0.40; pricey = 0.30 + 0.15 + 0.15 − 0.20 (pet unknown) = 0.40
  const cheap = mk('ZCHEAP', { price_vnd: 9_000_000, lat: 10.83, lng: 106.72, size_m2: 50, posted_at: '2026-11-01T00:00:00+07:00' });
  const pricey = mk('APRICEY', { price_vnd: 12_000_000, lat: 10.78, lng: 106.70, size_m2: 80, posted_at: '2026-12-15T00:00:00+07:00' });
  const r = rankCandidates([cand(pricey, { pet_unknown: true }), cand(cheap)], P01);
  expect(r.map((x) => x.score)).toEqual([0.4, 0.4]);
  expect(r.map((x) => x.listing.id)).toEqual(['ZCHEAP', 'APRICEY']);
});

test('empty input → empty output', () => expect(rankCandidates([], P01)).toEqual([]));

test('does not mutate the input', () => {
  const cs = [cand(pricyFar), cand(cheapNear)];
  const before = JSON.stringify(cs);
  rankCandidates(cs, P01);
  expect(JSON.stringify(cs)).toBe(before);
});
