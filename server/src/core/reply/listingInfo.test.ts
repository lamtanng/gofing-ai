import type { ListingView } from '@gofind/shared/contracts';
import { listingAnswer } from './listingInfo';

const view = (o: Partial<ListingView> = {}): ListingView => ({
  id: 'X1', title: 't', area: 'Gò Vấp', address_hint: '', lat: 0, lng: 0, price_vnd: 8_500_000, price_updated_at: '2026-12-10', bedrooms: 2, size_m2: 60,
  pet_policy: 'cat_ok', description: 'mô tả riêng', contact: { owner_id: 'U1', name: 'Anh A', phone: '0900000000', phone_masked: false }, viewing_slots: [],
  posted_at: '2026-12-10T00:00:00+07:00', status: 'active', feat: ['chỗ để xe', 'gần chợ'],
  labels: { stale_price: false, budget_status: 'within', pet_unknown: false, merged: null, maybe_dup_of: [] }, ...o,
});

test('an amenity named in the question is answered from the listing', () => {
  expect(listingAnswer(view(), 'căn này có chỗ để xe không?')).toMatch(/X1.*có ghi chỗ để xe/);
  expect(listingAnswer(view(), 'có thang máy ko')).toMatch(/không ghi là có thang máy.*hỏi/);
});
test('pet questions use the pet policy; "cho thuê" is not a pet question', () => {
  expect(listingAnswer(view(), 'nuôi mèo được không')).toMatch(/cho nuôi mèo/);
  expect(listingAnswer(view({ pet_policy: 'none' }), 'nuôi chó được không')).toMatch(/không nhận thú cưng/);
  expect(listingAnswer(view({ pet_policy: 'unknown' }), 'có cho nuôi thú cưng không')).toMatch(/chưa rõ/i);
  expect(listingAnswer(view({ pet_policy: 'none' }), 'căn này cho thuê giá nhiêu')).toMatch(/8,5 triệu/);
});
test('anything else gets the known facts and says the rest is not in the listing', () => {
  const s = listingAnswer(view(), 'hướng nhà thế nào');
  for (const x of ['X1', '2 phòng ngủ', '60 m²', '8,5 triệu/tháng', 'chỗ để xe']) expect(s).toContain(x);
  expect(s).toMatch(/không ghi rõ/);
});
test('a stale price is flagged; phone and description never enter the text', () => {
  const s = listingAnswer(view({ labels: { ...view().labels, stale_price: true } }), 'giá sao, cho xin số chủ nhà');
  expect(s).toMatch(/có thể đã thay đổi/); expect(s).not.toContain('0900000000'); expect(s).not.toContain('mô tả riêng');
});
