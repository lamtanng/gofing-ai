import { openDb } from '../db/db';
import { createListingService } from './listingService';
import { L, P01 } from '../../../test/fixtures/listings';

const PHONE10 = /(?<!\d)0\d{9}(?!\d)/;
let svc: ReturnType<typeof createListingService>;
beforeEach(() => { svc = createListingService(openDb(':memory:'), 'test-secret'); });

test('guest view contains no full phone anywhere', () => {
  const v = svc.toView(L, { role: 'guest', user_id: 'G1' });
  expect(JSON.stringify(v)).not.toMatch(PHONE10);
  expect(JSON.stringify(v)).not.toMatch(/901-234-567|0912\.345\.678|090 123 4567/);
  expect(v.contact.phone).toBe('090****567'); expect(v.contact.phone_masked).toBe(true);
  expect(v.title).toContain('090****567'); expect(v.address_hint).toContain('091****678');
  expect(v.description).toContain('090****567');
});
test('renter and other owner still masked', () => {
  expect(JSON.stringify(svc.toView(L, { role: 'renter', user_id: 'R1' }))).not.toMatch(PHONE10);
  expect(JSON.stringify(svc.toView(L, { role: 'owner', user_id: 'U099', owner_id: 'U099' }))).not.toMatch(PHONE10);
});
test('own owner sees full phone incl. description', () => {
  const v = svc.toView(L, { role: 'owner', user_id: 'U045', owner_id: 'U045' });
  expect(v.contact.phone).toBe('0901234567'); expect(v.contact.phone_masked).toBe(false);
  expect(v.description).toContain('090 123 4567');
});
test('view has features, default labels, and never phone hashes', () => {
  svc.upsertMany([L]);
  const v = svc.toView(L, { role: 'guest', user_id: 'G1' });
  expect(v.feat).toEqual(['ban công', 'thang máy']);
  expect(v.labels).toEqual({ stale_price: false, budget_status: 'unconfirmed', pet_unknown: false, merged: null, maybe_dup_of: [] });
  expect(JSON.stringify(v)).not.toContain(svc.hashesOf('L001')[0]);
});
test('extra overrides merge into labels', () => {
  const v = svc.toView(L, { role: 'guest', user_id: 'G1' }, { score: 0.8, labels: { stale_price: true } as any });
  expect(v.score).toBe(0.8); expect(v.labels.stale_price).toBe(true); expect(v.labels.maybe_dup_of).toEqual([]);
});
test('hashes = unique numbers across contact/title/address/description', () => {
  svc.upsertMany([L]);
  expect(svc.hashesOf('L001')).toHaveLength(2); // 0901234567 appears 3 times, 0912345678 once
});
test('upsert overwrites, byId/all/clear, places roundtrip', () => {
  svc.upsertMany([L, { ...L, id: 'L002' }]);
  svc.upsertMany([{ ...L, price_vnd: 9000000 }]);
  expect(svc.byId('L001')?.price_vnd).toBe(9000000);
  expect(svc.all().map((x) => x.id)).toEqual(['L001', 'L002']);
  svc.upsertPlaces([P01]);
  expect(svc.places()).toEqual([P01]);
  svc.clear();
  expect(svc.all()).toEqual([]); expect(svc.places()).toEqual([]);
});
test('extra cannot re-inject unmasked text or contact', () => {
  const v = svc.toView(L, { role: 'guest', user_id: 'G1' }, { title: L.title, description: L.description, contact: L.contact as any });
  expect(JSON.stringify(v)).not.toMatch(PHONE10);
  expect(JSON.stringify(v)).not.toMatch(/901-234-567|090 123 4567/);
});
test('unrecognised contact phone is still masked', () => {
  const v = svc.toView({ ...L, contact: { ...L.contact, phone: '028 3812 3456' } }, { role: 'guest', user_id: 'G1' });
  expect(v.contact.phone).not.toMatch(/3812/); expect(v.contact.phone.slice(-3)).toBe('456');
});

test('phones hidden in contact.name, area or an unrecognised contact.phone are masked for guests', () => {
  const odd = { ...L, area: 'Bình Thạnh 0911222333', contact: { ...L.contact, name: 'Anh Tuấn 0901234567', phone: '1900 5555 88' } };
  const v = svc.toView(odd, { role: 'guest', user_id: 'G1' });
  expect(v.contact.name).toBe('Anh Tuấn 090****567'); expect(v.area).toBe('Bình Thạnh 091****333');
  expect(v.contact.phone.replace(/\D/g, '')).toHaveLength(3);
});
