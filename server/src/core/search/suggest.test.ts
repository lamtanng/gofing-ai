import type { Brief, Listing } from '@gofind/shared/contracts';
import { applyChanges, suggestChanges } from './suggest';

const NOW = new Date('2026-12-17T10:00:00+07:00');
let n = 0;
const listing = (o: Partial<Listing>): Listing => ({
  id: `S${++n}`, title: '', area: 'Gò Vấp', address_hint: '', lat: 10, lng: 106, price_vnd: 8e6, price_updated_at: '2026-12-10', bedrooms: 2, size_m2: 60, pet_policy: 'all_ok',
  description: '', contact: { owner_id: 'U', name: '', phone: '' }, viewing_slots: [], posted_at: '2026-12-10T00:00:00+07:00', status: 'active', ...o,
});
const brief = (o: Record<string, unknown>): Brief => Object.fromEntries(Object.entries(o).map(([key, value]) => [key, { key, value, status: 'confirmed', source: 'user_message', updated_at: NOW.toISOString() }])) as Brief;
const keys = (s: ReturnType<typeof suggestChanges>) => s.map((x) => x.changes.map((c) => c.key).join('+'));

test('no listing in the area → other areas, most listings first; rented ones never count', () => {
  const ls = [listing({ area: 'Quận 3' }), listing({}), listing({}), listing({ area: 'Quận 7', status: 'rented' })];
  const s = suggestChanges(ls, brief({ areas: ['Quận 11'], bedrooms: 2 }), NOW);
  expect(s.map((x) => x.changes[0].value)).toEqual([['Gò Vấp'], ['Quận 3']]);
});
test('budget too low → the smallest budget that finds something, rounded up to 500k', () => {
  const s = suggestChanges([listing({ price_vnd: 9_200_000 }), listing({ price_vnd: 12e6 })], brief({ areas: ['Gò Vấp'], budget_max_vnd: 5e6 }), NOW);
  expect(s[0].changes).toEqual([{ key: 'budget_max_vnd', value: 9_500_000 }]);
});
test('bedrooms: the nearest count that exists; pet and size can be dropped', () => {
  const ls = [listing({ bedrooms: 1 }), listing({ bedrooms: 3 }), listing({ bedrooms: 6 })];
  expect(suggestChanges(ls, brief({ areas: ['Gò Vấp'], bedrooms: 5 }), NOW)[0].changes).toEqual([{ key: 'bedrooms', value: 6 }]);
  expect(keys(suggestChanges([listing({ pet_policy: 'none' })], brief({ pet: 'cat' }), NOW))).toEqual(['pet']);
  expect(suggestChanges([listing({})], brief({ size_min_m2: 90 }), NOW)[0].changes).toEqual([{ key: 'size_min_m2', value: null }]);
});
test('when no single change helps, the fewest changes together', () => {
  const s = suggestChanges([listing({ bedrooms: 1, price_vnd: 9e6 })], brief({ areas: ['Quận 11'], bedrooms: 4, budget_max_vnd: 9e6 }), NOW);
  expect(keys(s)).toEqual(['areas+bedrooms']);
});
test('every suggestion really has results, at most 5; nothing active → none', () => {
  const ls = ['Quận 1', 'Quận 3', 'Quận 4', 'Quận 5', 'Quận 6', 'Quận 7', 'Quận 8'].map((area) => listing({ area }));
  const b = brief({ areas: ['Quận 11'] }); const s = suggestChanges(ls, b, NOW);
  expect(s).toHaveLength(5); for (const x of s) expect(suggestChanges(ls, applyChanges(b, x.changes, NOW), NOW)).toEqual([]);
  expect(suggestChanges([listing({ status: 'rented' })], b, NOW)).toEqual([]);
});
