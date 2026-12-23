import type { ListingView } from '@gofind/shared/contracts';
import { listAnswer, listingAnswer } from './listingInfo';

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

// ---- the same question asked of several listings ----
test('"căn nào cho nuôi thú cưng": the listings are grouped by what the data says, every id once', () => {
  const vs = [view({ id: 'A1', pet_policy: 'cat_ok' }), view({ id: 'A2', pet_policy: 'none' }), view({ id: 'A3', pet_policy: 'cat_ok' }), view({ id: 'A4', pet_policy: 'unknown' }), view({ id: 'A5', pet_policy: 'all_ok' })];
  const t = listAnswer(vs, 'căn nào cho nuôi thú cưng nữa?')!;
  expect(t).toMatch(/^Trong 5 căn đang hiện: /);
  expect(t).toMatch(/cho nuôi mèo: A1, A3/); expect(t).toMatch(/cho nuôi chó và mèo: A5/); expect(t).toMatch(/không nhận thú cưng: A2/); expect(t).toMatch(/chưa rõ chính sách thú cưng[^:]*: A4/);
  for (const id of ['A1', 'A2', 'A3', 'A4', 'A5']) expect(t.split(id).length).toBe(2);
  expect(t.indexOf('A1')).toBeLessThan(t.indexOf('A2')); // what allows pets comes first
});
test('an amenity asked of several listings: which state it and which do not', () => {
  const vs = [view({ id: 'A1', feat: ['thang máy'] }), view({ id: 'A2', feat: [] }), view({ id: 'A3', feat: ['thang máy', 'chỗ để xe'] })];
  const t = listAnswer(vs, 'căn nào có thang máy')!;
  expect(t).toMatch(/có ghi thang máy: A1, A3/); expect(t).toMatch(/không ghi[^:]*thang máy[^:]*: A2/);
});
test('a question the listing fields cannot answer has no list answer', () => {
  expect(listAnswer([view({ id: 'A1' }), view({ id: 'A2' })], 'căn nào ổn hơn')).toBeNull();
  expect(listAnswer([view()], 'căn nào cho nuôi mèo')).toBeNull(); // one listing: answered as one listing
});
test('a question the fields cannot answer is named in the reply, so the facts read as an answer to it', () => {
  const s = listingAnswer(view(), 'có hồ bơi không');
  expect(s).toMatch(/^X1 — về "có hồ bơi không": /); expect(s).toContain('2 phòng ngủ'); expect(s).toMatch(/không ghi rõ/);
  // a long message is cut, and no question at all is not quoted
  expect(listingAnswer(view(), `căn này ${'rất '.repeat(40)}thế nào`)).toMatch(/^X1 — về ".{1,80}…": /);
  expect(listingAnswer(view(), '  ')).toMatch(/^X1: 2 phòng ngủ/);
});
test('a question about reaching the owner: says where the number is and what the assistant can do, never a number', () => {
  const masked = view({ contact: { owner_id: 'U1', name: 'Anh A', phone: '090****000', phone_masked: true } });
  const s = listingAnswer(masked, 'xin sđt a này đi', 'contact');
  expect(s).toMatch(/^X1: .*đã được che/); expect(s).toMatch(/đặt lịch xem/); expect(s).toMatch(/soạn tin/);
  expect(s).not.toMatch(/\d{3}/); expect(s).not.toMatch(/phòng ngủ|triệu/); // not the general facts
  // the owner of the listing is shown the number on the card: the reply must not say it is hidden
  const own = listingAnswer(view(), 'số của mình đâu', 'contact');
  expect(own).not.toMatch(/che/); expect(own).toMatch(/trên thẻ/); expect(own).not.toMatch(/\d{3}/);
});
test('the topic the model read answers when the words alone do not: pets and price', () => {
  expect(listingAnswer(view(), 'cún nhà mình ở được k', 'pet')).toBe('X1: cho nuôi mèo.');
  expect(listingAnswer(view(), 'nhiêu 1 tháng v', 'price')).toBe('X1: giá thuê 8,5 triệu/tháng.');
  expect(listingAnswer(view({ labels: { ...view().labels, stale_price: true } }), 'nhiêu v', 'price')).toMatch(/8,5 triệu\/tháng \(giá có thể đã thay đổi\)/);
  // a topic the fields cannot answer falls back to the general facts, as before
  expect(listingAnswer(view(), 'hướng nhà thế nào', 'other')).toMatch(/về "hướng nhà thế nào"/);
});
test('the same question asked of several listings: the topic read by the model groups them by pets', () => {
  const s = listAnswer([view(), view({ id: 'X2', pet_policy: 'none' })], 'cún ở được k mấy căn này', false, 'pet');
  expect(s).toMatch(/cho nuôi mèo: X1/); expect(s).toMatch(/không nhận thú cưng: X2/);
  expect(listAnswer([view(), view({ id: 'X2' })], 'xin số mấy căn này', false, 'contact')).toBeNull();
});
