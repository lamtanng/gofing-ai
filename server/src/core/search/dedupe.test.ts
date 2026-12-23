import type { Listing } from '@gofind/shared/contracts';
import { dedupeListings, unitTokens } from './dedupe';

const BASE: Listing = {
  id: 'L000',
  title: 'Căn hộ 2PN Bình Thạnh',
  area: 'Bình Thạnh',
  address_hint: '',
  lat: 10.8012,
  lng: 106.7003,
  price_vnd: 11_500_000,
  price_updated_at: '2026-11-20',
  bedrooms: 2,
  size_m2: 62,
  pet_policy: 'cat_ok',
  description: '',
  contact: { owner_id: 'U045', name: 'Anh Minh', phone: '0901234567' },
  viewing_slots: [],
  posted_at: '2026-11-20T09:00:00+07:00',
  status: 'active',
};

type Over = Partial<Omit<Listing, 'contact'>> & { owner_id?: string };
const mk = (id: string, over: Over): Listing => {
  const { owner_id, ...rest } = over;
  return { ...BASE, ...rest, id, contact: { ...BASE.contact, owner_id: owner_id ?? BASE.contact.owner_id } };
};

/** Fake phone hashes: each listing uses the hash of its owner_id unless `extra` says otherwise. */
const hashesFor = (ls: Listing[], extra: Record<string, string[]> = {}) => {
  const byId = new Map(ls.map((l) => [l.id, l]));
  return (id: string) => extra[id] ?? [`h-${byId.get(id)!.contact.owner_id}`];
};
const run = (ls: Listing[], extra?: Record<string, string[]>) => dedupeListings(ls, hashesFor(ls, extra));

// ---- plan cases ----

test('same unit, different wording → merged, representative = latest price update, price range', () => {
  const a = mk('L001', { price_vnd: 11_500_000, price_updated_at: '2026-11-20', title: 'Căn hộ 2PN gần chợ Bà Chiểu' });
  const b = mk('L017', { price_vnd: 11_000_000, price_updated_at: '2026-10-01', title: 'Cho thuê 2 phòng ngủ Bà Chiểu', lat: 10.80125, size_m2: 63 });
  const r = run([a, b]);
  expect(r.groups).toEqual([
    expect.objectContaining({ representative_id: 'L001', merged_ids: ['L001', 'L017'], price_range: [11_000_000, 11_500_000] }),
  ]);
  expect(r.maybe_dups).toEqual([]);
});

test('ANTI false merge: same broker, same building, same BR, similar size, different floor → not merged, not maybe', () => {
  const a = mk('L020', { description: 'Căn tầng 5, view hồ bơi', size_m2: 62 });
  const b = mk('L021', { description: 'Căn tầng 12, view thành phố', size_m2: 64, lat: 10.80122 });
  const r = run([a, b]);
  expect(r.groups).toEqual([]);
  expect(r.maybe_dups).toEqual([]);
});

test('ANTI false merge: different unit codes A12 vs B03 → not merged', () => {
  const r = run([mk('L030', { title: 'Căn A12 2PN' }), mk('L031', { title: 'Căn B03 2PN' })]);
  expect(r.groups).toEqual([]);
  expect(r.maybe_dups).toEqual([]);
});

test('partial match (60m apart, size +8%) → maybe_dup only', () => {
  const r = run([mk('L040', {}), mk('L041', { lat: 10.80174, size_m2: 67 })]);
  expect(r.groups).toEqual([]);
  expect(r.maybe_dups).toEqual([['L040', 'L041']]);
});

test('different bedrooms → never', () =>
  expect(run([mk('L050', {}), mk('L051', { bedrooms: 3 })])).toEqual({ groups: [], maybe_dups: [] }));

test('unit tokens', () => expect(unitTokens('Căn A12, tầng 5, lầu 3')).toEqual(['căn a12', 'tầng 5', 'tầng 3']));

// ---- edge cases ----

test('identical floor in both listings does not veto', () => {
  const r = run([mk('L060', { description: 'Căn tầng 5, ban công' }), mk('L061', { title: 'Tầng 5 view đẹp', lat: 10.80121 })]);
  expect(r.groups.map((g) => g.merged_ids)).toEqual([['L060', 'L061']]);
});

test('floor stated on only one side does not veto (nothing contradicts)', () => {
  const r = run([mk('L062', { description: 'Căn tầng 5' }), mk('L063', {})]);
  expect(r.groups.map((g) => g.merged_ids)).toEqual([['L062', 'L063']]);
});

test('same floor but different unit code still vetoes', () => {
  const r = run([mk('L064', { description: 'Căn A12 tầng 5' }), mk('L065', { description: 'Căn A15 tầng 5' })]);
  expect(r).toEqual({ groups: [], maybe_dups: [] });
});

test('different block vetoes', () => {
  const r = run([mk('L066', { address_hint: 'Block A, chung cư X' }), mk('L067', { address_hint: 'Block B, chung cư X' })]);
  expect(r).toEqual({ groups: [], maybe_dups: [] });
});

test('different owner and no shared phone hash → never, even at the same spot', () =>
  expect(run([mk('L070', {}), mk('L071', { owner_id: 'U099' })])).toEqual({ groups: [], maybe_dups: [] }));

test('different owner_id but shared phone hash → same owner → merged', () => {
  const ls = [mk('L072', {}), mk('L073', { owner_id: 'U099' })];
  const r = run(ls, { L072: ['h-owner', 'h-phoneX'], L073: ['h-phoneX'] });
  expect(r.groups.map((g) => g.merged_ids)).toEqual([['L072', 'L073']]);
});

test('size within 3% but 50m apart → maybe, not merged', () => {
  const r = run([mk('L074', {}), mk('L075', { lat: 10.80165 })]);
  expect(r.groups).toEqual([]);
  expect(r.maybe_dups).toEqual([['L074', 'L075']]);
});

test('close but size differs > 10% → nothing', () =>
  expect(run([mk('L076', {}), mk('L077', { size_m2: 70 })])).toEqual({ groups: [], maybe_dups: [] }));

test('farther than 100m → nothing', () =>
  expect(run([mk('L078', {}), mk('L079', { lat: 10.8025 })])).toEqual({ groups: [], maybe_dups: [] }));

test('same price → no price_range; price_history lists every member oldest first', () => {
  const r = run([
    mk('L080', { price_updated_at: '2026-12-01' }),
    mk('L081', { price_updated_at: '2026-10-05' }),
  ]);
  expect(r.groups).toHaveLength(1);
  expect(r.groups[0]!.price_range).toBeUndefined();
  expect(r.groups[0]!.representative_id).toBe('L080');
  expect(r.groups[0]!.price_history).toEqual([
    { id: 'L081', price_vnd: 11_500_000, price_updated_at: '2026-10-05' },
    { id: 'L080', price_vnd: 11_500_000, price_updated_at: '2026-12-01' },
  ]);
});

test('price_updated_at tie → latest posted_at wins', () => {
  const r = run([
    mk('L082', { posted_at: '2026-11-01T08:00:00+07:00' }),
    mk('L083', { posted_at: '2026-11-15T08:00:00+07:00' }),
  ]);
  expect(r.groups[0]!.representative_id).toBe('L083');
});

test('three copies chain into one group, merged_ids sorted, range spans all prices', () => {
  const r = run([
    mk('L092', { price_vnd: 12_000_000, price_updated_at: '2026-12-10' }),
    mk('L090', { price_vnd: 11_000_000, price_updated_at: '2026-10-01' }),
    mk('L091', { price_vnd: 11_500_000, price_updated_at: '2026-11-01', lat: 10.80121 }),
  ]);
  expect(r.groups).toEqual([
    expect.objectContaining({ representative_id: 'L092', merged_ids: ['L090', 'L091', 'L092'], price_range: [11_000_000, 12_000_000] }),
  ]);
});

test('ANTI false merge through a chain: floor 5 ~ (no floor) ~ floor 12 must not end up in one group', () => {
  const r = run([
    mk('L100', { description: 'Căn tầng 5' }),
    mk('L101', {}),
    mk('L102', { description: 'Căn tầng 12' }),
  ]);
  for (const g of r.groups) expect(g.merged_ids.includes('L100') && g.merged_ids.includes('L102')).toBe(false);
  expect(r.groups).toHaveLength(1);
  // the vetoed pair must not resurface as a 'có thể trùng' label via the representative either
  expect(r.maybe_dups.some(([a, b]) => a === 'L100' && b === 'L102')).toBe(false);
});

test('maybe_dups point at representatives and never pair a group with itself', () => {
  const r = run([
    mk('L110', { price_updated_at: '2026-12-01' }),
    mk('L111', { price_updated_at: '2026-10-01', lat: 10.80121 }),
    mk('L112', { lat: 10.80174, size_m2: 67 }),
  ]);
  expect(r.groups.map((g) => g.representative_id)).toEqual(['L110']);
  expect(r.maybe_dups).toEqual([['L110', 'L112']]);
});

test('unit tokens: diacritics-free and varied spellings', () => {
  expect(unitTokens('can ho B03, lau 12, toa C')).toEqual(['căn b03', 'tầng 12', 'block c']);
  expect(unitTokens('Phòng 305 tầng 3')).toEqual(['căn 305', 'tầng 3']);
  expect(unitTokens('Căn hộ 2 phòng ngủ, 2PN, nhà 3 tầng, căn tầng 7')).toEqual(['tầng 7']);
  expect(unitTokens('Căn A12, căn A12')).toEqual(['căn a12']);
  expect(unitTokens('')).toEqual([]);
});
