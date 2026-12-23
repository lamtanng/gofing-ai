import type { NluOutput, Place } from '@gofind/shared/contracts';
import { normalizePatch } from './normalizePatch';

const THU = new Date('2026-12-17T10:00:00+07:00');
const P01: Place = { id: 'P01', name: 'Chợ Bến Thành', aliases: ['quận 1', 'q1', 'trung tâm'], lat: 10.7725, lng: 106.698 };
const nlu = (patch: NluOutput['patch'], places_raw: string[] = []): NluOutput => ({ intent: 'search', goals: [], patch, refs: [], places_raw, vague: [] });
const e = (key: any, raw: string) => ({ key, raw, mode: 'explicit' as const });
const val = (o: ReturnType<typeof normalizePatch>, key: string) => o.items.find((i) => i.key === key)?.value;

test('areas, budget, bedrooms, pet, date', () => {
  const o = normalizePatch(nlu([e('areas', 'Gò Vấp|Quận 3'), e('budget_max_vnd', 'tối đa 9 triệu'), e('bedrooms', '1 phòng ngủ'), e('pet', 'chó'), e('viewing_date', 'chủ nhật này')]), THU, [P01]);
  expect(val(o, 'areas')).toEqual(['Gò Vấp', 'Quận 3']); expect(val(o, 'budget_max_vnd')).toBe(9e6);
  expect(val(o, 'bedrooms')).toBe(1); expect(val(o, 'pet')).toBe('dog'); expect(val(o, 'viewing_date')).toBe('2026-12-20');
  expect(o.items[0]).toMatchObject({ mode: 'explicit', source: 'user_message', raw: 'Gò Vấp|Quận 3' });
});
test('landmark from places_raw resolves to a place id; unknown place → noDataPlaces', () => {
  expect(val(normalizePatch(nlu([], ['trung tâm']), THU, [P01]), 'landmark')).toBe('P01');
  const o = normalizePatch(nlu([], ['Đầm Sen']), THU, [P01]);
  expect(o.noDataPlaces).toEqual(['Đầm Sen']); expect(val(o, 'landmark')).toBeUndefined();
});
test('lower-bound money goes to budget_min; approx keeps the upper bound', () => {
  expect(val(normalizePatch(nlu([e('budget_max_vnd', 'từ 10 triệu trở lên')]), THU, []), 'budget_min_vnd')).toBe(10e6);
  expect(val(normalizePatch(nlu([e('budget_max_vnd', 'khoảng 10 triệu')]), THU, []), 'budget_max_vnd')).toBe(11e6);
});
test('pets: both / none / cat words', () => {
  expect(val(normalizePatch(nlu([e('pet', 'chó và mèo')]), THU, []), 'pet')).toBe('both');
  expect(val(normalizePatch(nlu([e('pet', 'không nuôi thú cưng')]), THU, []), 'pet')).toBe('none');
  expect(val(normalizePatch(nlu([e('pet', 'meo')]), THU, []), 'pet')).toBe('cat');
});
test('time: exact → HH:mm, part of day → range; date with time also yields time', () => {
  expect(val(normalizePatch(nlu([e('viewing_time', '3h chiều')]), THU, []), 'viewing_time')).toBe('15:00');
  expect(val(normalizePatch(nlu([e('viewing_time', 'buổi sáng')]), THU, []), 'viewing_time')).toEqual(['08:00', '12:00']);
  const o = normalizePatch(nlu([e('viewing_date', 'thứ 7 này 9h')]), THU, []);
  expect(val(o, 'viewing_date')).toBe('2026-12-19'); expect(val(o, 'viewing_time')).toBe('09:00');
});
test('vague or unparseable values never become items; they are reported as vague', () => {
  const o = normalizePatch(nlu([e('viewing_date', 'cuối tuần'), e('budget_max_vnd', 'rẻ thôi'), e('areas', 'chỗ nào yên tĩnh'), e('bedrooms', 'rộng rãi')]), THU, []);
  expect(o.items).toEqual([]);
  expect(o.vague.map((v) => v.key).sort()).toEqual(['areas', 'bedrooms', 'budget_max_vnd', 'viewing_date']);
});
test('inferred mode is preserved (state machine decides), sizes parsed', () => {
  const o = normalizePatch(nlu([{ key: 'size_min_m2', raw: '50m2', mode: 'inferred' }]), THU, []);
  expect(o.items).toEqual([{ key: 'size_min_m2', value: 50, mode: 'inferred', source: 'user_message', raw: '50m2' }]);
});
test('model-supplied vague entries are passed through', () => {
  expect(normalizePatch({ ...nlu([]), vague: [{ key: 'viewing_date', raw: 'hôm nào rảnh' }] }, THU, []).vague).toEqual([{ key: 'viewing_date', raw: 'hôm nào rảnh' }]);
});
test('an explicit viewing_time wins over a time inside the date phrase', () => {
  const o = normalizePatch(nlu([e('viewing_date', 'thứ 7 này 9h'), e('viewing_time', '3h chiều')]), THU, []);
  expect(val(o, 'viewing_time')).toBe('15:00');
});

test('household size → inferred bedrooms (one room per couple, one more for children)', () => {
  const inf = (raw: string) => normalizePatch(nlu([{ key: 'bedrooms', raw, mode: 'inferred' }]), THU, [P01]).items.find((i) => i.key === 'bedrooms');
  expect(inf('2 người lớn và 1 em bé')).toMatchObject({ value: 2, mode: 'inferred' });
  expect(inf('2 người lớn')?.value).toBe(1);
  expect(inf('vợ chồng và 2 con nhỏ')?.value).toBe(2);
  expect(inf('4 người lớn')?.value).toBe(2);
});
