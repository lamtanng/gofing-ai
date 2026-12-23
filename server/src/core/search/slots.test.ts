import type { Listing } from '@gofind/shared/contracts';
import { availableSlots, bookingKey, slotsOnFirstDate } from './slots';

const NOW = new Date('2026-12-17T10:00:00+07:00');
const base: Listing = {
  id: 'X', title: 'Căn hộ 2PN', area: 'Bình Thạnh', address_hint: '', lat: 10.8012, lng: 106.7003, price_vnd: 11_500_000,
  price_updated_at: '2026-12-10', bedrooms: 2, size_m2: 62, pet_policy: 'cat_ok', description: '',
  contact: { owner_id: 'U045', name: 'Anh Minh', phone: '0901234567' }, viewing_slots: [], posted_at: '2026-12-01T08:00:00+07:00', status: 'active',
};
const mk = (id: string, over: Partial<Listing>): Listing => ({ ...base, id, ...over });

// ---- plan case (verbatim) ----
test('slots: drop past and booked, filter by date', () => {
  const l = mk('X', { viewing_slots: ['2026-12-17T09:00:00+07:00', '2026-12-19T09:00:00+07:00', '2026-12-19T15:00:00+07:00', '2026-12-20T10:00:00+07:00'] });
  expect(availableSlots(l, '2026-12-19', NOW, new Set(['X|2026-12-19T09:00:00+07:00']))).toEqual(['2026-12-19T15:00:00+07:00']);
  expect(availableSlots(l, null, NOW, new Set())).toHaveLength(3);
});

// ---- edge cases ----
test('booking key format', () => expect(bookingKey('X', '2026-12-19T09:00:00+07:00')).toBe('X|2026-12-19T09:00:00+07:00'));

test('a slot exactly at now is not available (must be after now)', () => {
  const l = mk('X', { viewing_slots: ['2026-12-17T10:00:00+07:00', '2026-12-17T10:30:00+07:00'] });
  expect(availableSlots(l, null, NOW, new Set())).toEqual(['2026-12-17T10:30:00+07:00']);
});

test('booked set only affects its own listing', () => {
  const l = mk('Y', { viewing_slots: ['2026-12-19T09:00:00+07:00'] });
  expect(availableSlots(l, null, NOW, new Set(['X|2026-12-19T09:00:00+07:00']))).toEqual(['2026-12-19T09:00:00+07:00']);
});

test('results are chronological whatever the data order', () => {
  const l = mk('X', { viewing_slots: ['2026-12-20T10:00:00+07:00', '2026-12-19T15:00:00+07:00', '2026-12-19T09:00:00+07:00'] });
  expect(availableSlots(l, null, NOW, new Set())).toEqual(['2026-12-19T09:00:00+07:00', '2026-12-19T15:00:00+07:00', '2026-12-20T10:00:00+07:00']);
});

test('date is the +07:00 calendar day, also for slots written in UTC', () => {
  // 2026-12-18T20:00Z is 2026-12-19 03:00 in Vietnam
  const l = mk('X', { viewing_slots: ['2026-12-18T20:00:00Z', '2026-12-19T17:30:00Z'] });
  expect(availableSlots(l, '2026-12-19', NOW, new Set())).toEqual(['2026-12-18T20:00:00Z']);
  expect(availableSlots(l, '2026-12-20', NOW, new Set())).toEqual(['2026-12-19T17:30:00Z']);
});

test('invalid slot strings and duplicates are ignored', () => {
  const l = mk('X', { viewing_slots: ['not a date', '2026-12-19T09:00:00+07:00', '2026-12-19T09:00:00+07:00'] });
  expect(availableSlots(l, null, NOW, new Set())).toEqual(['2026-12-19T09:00:00+07:00']);
});

test('no slots → empty', () => expect(availableSlots(mk('X', {}), '2026-12-19', NOW, new Set())).toEqual([]));

test('first date with slots: date, then alt_date (Task 3 "T7 này" when today is T7)', () => {
  const l = mk('X', { viewing_slots: ['2026-12-19T09:00:00+07:00', '2026-12-26T09:00:00+07:00'] });
  const sat = new Date('2026-12-19T10:00:00+07:00'); // today's 09:00 has passed
  expect(slotsOnFirstDate(l, ['2026-12-19', '2026-12-26'], sat, new Set())).toEqual({ date: '2026-12-26', slots: ['2026-12-26T09:00:00+07:00'] });
  expect(slotsOnFirstDate(l, ['2026-12-19', undefined], NOW, new Set())).toEqual({ date: '2026-12-19', slots: ['2026-12-19T09:00:00+07:00'] });
  expect(slotsOnFirstDate(l, ['2026-12-20', null], NOW, new Set())).toBeNull();
});
