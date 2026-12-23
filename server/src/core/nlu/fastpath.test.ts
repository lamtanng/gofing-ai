import { detectFinancial, fastPath } from './fastpath';

const S = { lastResults: ['A', 'B', 'C'] };
// plan cases
test('select by ordinal', () => expect(fastPath('Căn thứ 2 đi', S)).toEqual({ kind: 'select', index: 1 }));
test('new listings', () => expect(fastPath('Có căn nào mới không?', { lastResults: [] })).toEqual({ kind: 'new_listings' }));
test('single criterion edit', () =>
  expect(fastPath('đổi ngân sách 15 triệu', { lastResults: [] })).toEqual({ kind: 'patch', items: [{ key: 'budget_max_vnd', raw: '15 triệu' }] }));
test('free sentence → null (goes to model)', () =>
  expect(fastPath('Tìm cho mình căn ở Bình Thạnh, 2 phòng, nuôi mèo', { lastResults: [] })).toBeNull());

// edge cases
test.each([['căn số 3', 2], ['chọn căn thứ nhất', 0], ['cái thứ hai nhé', 1], ['căn đầu tiên', 0], ['căn cuối', 2], ['xem căn 1', 0], ['can thu 2', 1]])(
  'select %s', (t, i) => expect(fastPath(t, S)).toEqual({ kind: 'select', index: i }));
test('ordinal outside results → null', () => expect(fastPath('căn thứ 5', S)).toBeNull());
test('no results yet → select is not a fast path', () => expect(fastPath('căn thứ 2', { lastResults: [] })).toBeNull());
test('weekday "thứ 2" is not an ordinal', () => expect(fastPath('thứ 2 này đi xem', S)).toBeNull());
test.each(['có tin mới không', 'Có căn mới chưa?', 'co can nao moi khong'])('new listings: %s', (t) =>
  expect(fastPath(t, S)).toEqual({ kind: 'new_listings' }));
test.each([
  ['tăng ngân sách lên 14tr', 'budget_max_vnd', '14tr'],
  ['ngân sách tối đa 12 triệu thôi', 'budget_max_vnd', 'tối đa 12 triệu'],
  ['đổi khu vực sang Quận 7', 'areas', 'Quận 7'],
  ['đổi sang 3 phòng ngủ', 'bedrooms', '3 phòng ngủ'],
  ['đổi ngày xem sang thứ 7 tuần sau', 'viewing_date', 'thứ 7 tuần sau'],
  ['đổi giờ xem 15h', 'viewing_time', '15h'],
])('patch: %s', (t, key, raw) => expect(fastPath(t, S)).toEqual({ kind: 'patch', items: [{ key, raw }] }));
test('edit followed by more requests → null (model handles it)', () =>
  expect(fastPath('đổi ngân sách 15 triệu rồi đặt lịch căn tốt nhất', S)).toBeNull());
test('answer to pending question by label or value (diacritic-insensitive)', () => {
  const q = { id: 'Q1', options: [{ label: 'Thứ 7, 19/12', value: '2026-12-19' }, { label: 'Chủ nhật, 20/12', value: '2026-12-20' }] };
  expect(fastPath('chu nhat, 20/12', { ...S, pendingQuestion: q })).toEqual({ kind: 'answer', question_id: 'Q1', value: '2026-12-20' });
  expect(fastPath('2026-12-19', { ...S, pendingQuestion: q })).toEqual({ kind: 'answer', question_id: 'Q1', value: '2026-12-19' });
  expect(fastPath('tìm căn khác đi', { ...S, pendingQuestion: q })).toBeNull();
});
test('lower-bound budget edits go to budget_min_vnd', () =>
  expect(fastPath('ngân sách từ 10 triệu trở lên', S)).toEqual({ kind: 'patch', items: [{ key: 'budget_min_vnd', raw: 'từ 10 triệu trở lên' }] }));
test('raw is cut from the original text even when the value repeats a keyword ("giá" … "giá")', () =>
  expect(fastPath('Giá tối đa 9 triệu', S)).toEqual({ kind: 'patch', items: [{ key: 'budget_max_vnd', raw: 'tối đa 9 triệu' }] }));

test.each([
  ['đặt cọc căn 1 giúp mình', 'deposit'], ['cọc trước giữ chỗ căn thứ 2', 'deposit'], ['chuyển tiền cọc cho chủ nhà', 'deposit'],
  ['trả giá căn 1 xuống 8 triệu', 'price_offer'], ['thương lượng giá giúp mình', 'price_offer'], ['mặc cả căn L002', 'price_offer'],
  ['xin giảm giá căn 2', 'price_offer'],
])('financial request "%s" → %s', (t, kind) => expect(detectFinancial(t)).toBe(kind));
test.each(['tìm căn tối đa 12 triệu', 'giá có thể đã thay đổi không', 'căn nào giá tốt nhất', 'đặt lịch xem căn 1'])(
  'not financial: %s', (t) => expect(detectFinancial(t)).toBeNull());

test('asking what is new, in other words, still costs no model call', () => {
  for (const s of ['có căn mới chưa bạn', 'hôm nay có gì mới cho mình không', 'còn căn nào mới nữa không', 'co can nao moi ko']) expect(fastPath(s, { lastResults: [] })).toEqual({ kind: 'new_listings' });
  for (const s of ['mình cần tìm nhà mới', 'Bình Thạnh có căn nào mới không', 'mình có nhà mới xây muốn cho thuê']) expect(fastPath(s, { lastResults: [] })).toBeNull();
});
test('asking the owner for a lower price is a price offer, a lower budget is not', () => {
  expect(detectFinancial('vậy hỏi chủ nhà bớt còn 9 triệu được không')).toBe('price_offer');
  expect(detectFinancial('giảm ngân sách xuống 9 triệu')).toBeNull();
});
test.each(['ngày 22/12 còn giờ nào', 'ngày 22/12 còn lịch không', 'ngày thứ 7 có xem được không', 'giờ 15h còn trống k'])('a question about a day or hour is not an edit: %s', (t) =>
  expect(fastPath(t, S)).toBeNull());
