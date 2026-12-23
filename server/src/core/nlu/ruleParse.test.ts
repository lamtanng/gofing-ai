import { ruleParse } from './ruleParse';

const SAMPLE_LIKE = 'Tìm cho mình căn thuê ở Gò Vấp hoặc Quận 3, tối đa 9 triệu, 1 phòng ngủ, nuôi chó được. Chọn 2 căn tốt nhất, so sánh quãng đường tới trung tâm, rồi đặt lịch xem căn tốt nhất vào chủ nhật này và soạn sẵn tin nhắn cho chủ nhà.';
const keys = (t: string) => Object.fromEntries(ruleParse(t).patch.map((p) => [p.key, p.raw]));

// plan case
test('rule parser extracts sample-like request', () => {
  const o = ruleParse(SAMPLE_LIKE);
  expect(o.goals).toEqual(['search', 'rank:2', 'distance:landmark', 'book:best', 'draft_message:best']);
  expect(o.patch).toEqual(expect.arrayContaining([
    { key: 'areas', raw: 'Gò Vấp|Quận 3', mode: 'explicit' }, { key: 'budget_max_vnd', raw: 'tối đa 9 triệu', mode: 'explicit' },
    { key: 'bedrooms', raw: '1 phòng ngủ', mode: 'explicit' }, { key: 'pet', raw: 'chó', mode: 'explicit' },
    { key: 'viewing_date', raw: 'chủ nhật này', mode: 'explicit' }]));
  expect(o.places_raw).toEqual(['trung tâm']);
  expect(o.intent).toBe('search');
});

// edge cases
test('area without a preposition still found; landmark area not taken as search area', () => {
  expect(keys('tìm nhà Bình Thạnh 2pn')).toMatchObject({ areas: 'Bình Thạnh', bedrooms: '2pn' });
  const o = ruleParse('tìm căn gần Quận 1, 2 phòng ngủ');
  expect(o.patch.find((p) => p.key === 'areas')).toBeUndefined(); expect(o.places_raw).toEqual(['Quận 1']);
});
test('money spans: shorthand, range, lower bound', () => {
  expect(keys('tìm căn tối đa 12tr5')).toMatchObject({ budget_max_vnd: 'tối đa 12tr5' });
  expect(keys('giá từ 8 đến 10 triệu')).toMatchObject({ budget_max_vnd: 'từ 8 đến 10 triệu' });
  expect(keys('ngân sách từ 10 triệu trở lên')).toMatchObject({ budget_min_vnd: 'từ 10 triệu trở lên' });
});
test('62m2 is a size, not money; "từ 50m2" → size_min', () => {
  const k = keys('căn 62m2, từ 50m2 trở lên');
  expect(k.budget_max_vnd).toBeUndefined(); expect(k.size_min_m2).toBe('50m2');
});
test('"căn thứ 2" is a reference, not Monday', () => {
  const o = ruleParse('đặt lịch căn thứ 2 giúp mình');
  expect(o.patch.find((p) => p.key === 'viewing_date')).toBeUndefined();
  expect(o.refs).toEqual([{ raw: 'căn thứ 2', index: 1 }]); expect(o.goals).toEqual(['book:ref:2']); expect(o.intent).toBe('book');
});
test('date and time: "3h chiều thứ 7 tuần sau", "cuối tuần", "mốt", "buổi sáng"', () => {
  expect(keys('xem nhà 3h chiều thứ 7 tuần sau')).toMatchObject({ viewing_date: 'thứ 7 tuần sau', viewing_time: '3h chiều' });
  expect(keys('hẹn xem cuối tuần')).toMatchObject({ viewing_date: 'cuối tuần' });
  expect(keys('mốt đi xem')).toMatchObject({ viewing_date: 'mốt' });
  expect(keys('xem buổi sáng thứ 7')).toMatchObject({ viewing_time: 'buổi sáng', viewing_date: 'thứ 7' });
});
test('"tối đa" is not evening and "tới" is not "tối"', () => {
  const k = keys('tối đa 9 triệu, gần tới chợ');
  expect(k.viewing_time).toBeUndefined();
});
test('pets: both, none, cat', () => {
  expect(keys('nuôi chó và mèo')).toMatchObject({ pet: 'chó và mèo' });
  expect(keys('không nuôi thú cưng')).toMatchObject({ pet: 'không nuôi thú cưng' });
  expect(keys('mình có nuôi mèo')).toMatchObject({ pet: 'mèo' });
});
test('no diacritics input', () => {
  const o = ruleParse('tim can o binh thanh toi da 10 trieu 2 phong ngu nuoi meo');
  expect(Object.fromEntries(o.patch.map((p) => [p.key, p.raw]))).toMatchObject({ areas: 'Bình Thạnh', budget_max_vnd: 'toi da 10 trieu', bedrooms: '2 phong ngu', pet: 'meo' });
});
test('other intents', () => {
  expect(ruleParse('có căn nào mới không').intent).toBe('new_listings');
  expect(ruleParse('so sánh giúp mình mấy căn này').goals).toEqual(['compare']);
  expect(ruleParse('chào bạn').intent).toBe('unknown');
  expect(ruleParse('soạn tin nhắn cho chủ nhà căn tốt nhất').goals).toEqual(['draft_message:best']);
});
test('output always satisfies NluOutputSchema limits', async () => {
  const { NluOutputSchema } = await import('@gofind/shared/contracts');
  expect(NluOutputSchema.safeParse(ruleParse(SAMPLE_LIKE + ' ' + 'x'.repeat(500))).success).toBe(true);
  expect(NluOutputSchema.safeParse(ruleParse('')).success).toBe(true);
});
test('a place starting with "Đ…" after "tới" is a landmark ("Đầm Sen" folds to "dam", not "da")', () =>
  expect(ruleParse('so sánh quãng đường tới Đầm Sen').places_raw).toEqual(['Đầm Sen']));

// Final review: bare "căn N" references and date-only patches.
test('"căn N" without "thứ" is a reference; "căn 2 phòng ngủ" / "cần 3 căn" are not', () => {
  expect(ruleParse('so sánh căn 1 và căn 2').refs.map((r) => r.index)).toEqual([0, 1]);
  expect(ruleParse('đặt lịch xem căn 2 thứ 7').goals).toEqual(['book:ref:2']);
  expect(ruleParse('tìm căn 2 phòng ngủ').refs).toEqual([]);
  expect(ruleParse('mình cần 3 căn ở Bình Thạnh').refs).toEqual([]);
  expect(ruleParse('căn 2pn Phú Nhuận').refs).toEqual([]);
});
test('a viewing date/time alone does not start a new search', () =>
  expect(ruleParse('hẹn xem căn thứ 1 vào chủ nhật').goals).toEqual(['book:ref:1']));

test('household phrase → bedrooms patch marked inferred; an explicit bedroom count wins', () => {
  const p = ruleParse('nhà mình có 2 người lớn và 1 em bé').patch.find((x) => x.key === 'bedrooms');
  expect(p).toMatchObject({ mode: 'inferred' }); expect(p!.raw).toContain('người lớn');
  expect(ruleParse('2 người lớn, cần 3 phòng ngủ').patch.find((x) => x.key === 'bedrooms')).toMatchObject({ raw: '3 phòng ngủ', mode: 'explicit' });
  expect(ruleParse('còn căn nào không').patch.find((x) => x.key === 'bedrooms')).toBeUndefined();
});
test('"ở gần X quận N": the district is part of the place, not a search area; the place name stops at "thì"', () => {
  const r = ruleParse('ở gần tòa Sao Mai quận 11 thì căn nào gần hơn');
  expect(r.patch.some((p) => p.key === 'areas')).toBe(false); expect(r.places_raw).toEqual(['tòa Sao Mai quận 11']);
  expect(ruleParse('ở Gò Vấp gần chợ quận 3').patch.find((p) => p.key === 'areas')?.raw).toBe('Gò Vấp');
  expect(ruleParse('gần cầu Thị Nghè').places_raw).toEqual(['cầu Thị Nghè']);
});
test('"đổi sang thứ 3" adds no morning; "sáng thứ 3" does', () => {
  const time = (t: string) => ruleParse(t).patch.find((p) => p.key === 'viewing_time')?.raw;
  expect(time('à đổi sang thứ 3 nha')).toBeUndefined(); expect(time('đổi sang sáng thứ 3')).toBe('sáng'); expect(time('sang thu 3 di xem nha')).toBe('sang');
});

test('"căn đầu tiên" is the first listing; "tuần tới" is next week, not a place', () => {
  expect(ruleParse('ok vậy qua xem căn đầu tiên thứ 7 này được không').refs).toEqual([{ raw: 'căn đầu tiên', index: 0 }]);
  const r = ruleParse('thứ hai tuần tới cô qua coi nhà được hông');
  expect(r.places_raw).toEqual([]); expect(r.patch).toContainEqual({ key: 'viewing_date', raw: 'thứ hai tuần tới', mode: 'explicit' });
});
test('English day names and other ways to ask for what is new', () => {
  const r = ruleParse('book viewing căn đầu Saturday nha');
  expect(r.patch).toContainEqual({ key: 'viewing_date', raw: 'Saturday', mode: 'explicit' }); expect(r.goals).toEqual(['book:ref:1']);
  expect(ruleParse('có căn mới chưa bạn').intent).toBe('new_listings');
});
test('a question about a listing on the list is a question, not a selection or a search', () => {
  for (const s of ['căn 2 có thang máy không?', 'căn 1 còn k ad', 'căn thứ 2 bao nhiêu mét vuông', 'căn 3 nuôi chó được không']) expect(ruleParse(s)).toMatchObject({ intent: 'ask_listing_info', goals: [] });
  expect(ruleParse('căn thứ 2 đi').intent).toBe('select');
  expect(ruleParse('đặt lịch căn 2 được không').intent).toBe('book');
});
test('"nhắn chủ nhà" asks for a message draft', () => {
  expect(ruleParse('đặt lịch xem căn tốt nhất thứ 7 và nhắn chủ nhà').goals).toEqual(['book:best', 'draft_message:best']);
});
test('asking whether a viewing is possible is a viewing request, not a question about the listing', () => {
  expect(ruleParse('ok vậy qua xem căn đầu tiên thứ 7 này được không').intent).toBe('select');
  expect(ruleParse('cuối tuần mình rảnh, qua xem căn 1 được không').intent).toBe('select');
});
