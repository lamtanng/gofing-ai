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
test('districts written side by side without a separator are all kept', () => {
  const areas = (raw: string) => val(normalizePatch(nlu([e('areas', raw)]), THU, []), 'areas');
  expect(areas('thủ đức bình thạnh')).toEqual(['Thủ Đức', 'Bình Thạnh']);
  expect(areas('quận 3 gò vấp, tân bình')).toEqual(['Quận 3', 'Gò Vấp', 'Tân Bình']);
  expect(areas('BT|q1')).toEqual(['Bình Thạnh', 'Quận 1']); // whole-value abbreviations still work
});
const withValue = (key: any, raw: string, value: string[]) => normalizePatch(nlu([{ ...e(key, raw), value }]), THU, []);
test('model districts already named in the span → explicit, not a guess', () => {
  const o = withValue('areas', 'bình thạnh thủ đức hoặc quận 9', ['Bình Thạnh', 'Thủ Đức', 'Quận 9']);
  expect(o.items[0]).toMatchObject({ value: ['Bình Thạnh', 'Thủ Đức', 'Quận 9'], mode: 'explicit' }); expect(o.guessed).toEqual([]);
});
test('a district only the model knows ("Thảo Điền" → Thủ Đức) is kept as a guess', () => {
  const o = withValue('areas', 'Thảo Điền', ['Thủ Đức']);
  expect(o.items[0]).toMatchObject({ value: ['Thủ Đức'], mode: 'inferred' }); expect(o.guessed).toEqual(['areas']); expect(o.vague).toEqual([]);
});
test('model names outside the district table are dropped; districts the model forgot are kept', () => {
  expect(val(withValue('areas', 'gò vấp quận 3', ['Gò Vấp', 'Atlantis']), 'areas')).toEqual(['Gò Vấp', 'Quận 3']);
  const o = withValue('areas', 'chỗ yên tĩnh', ['Atlantis']);
  expect(o.items).toEqual([]); expect(o.vague).toEqual([{ key: 'areas', raw: 'chỗ yên tĩnh' }]);
});
const withPlain = (key: any, raw: string, plain: string, mode: 'explicit' | 'inferred' = 'explicit') => normalizePatch(nlu([{ key, raw, plain, mode }]), THU, []);
test('money the rules cannot read is computed from the model\'s rewording, never from a number of its own', () => {
  const o = withPlain('budget_max_vnd', 'chục triệu', '10 triệu');
  expect(o.items[0]).toMatchObject({ key: 'budget_max_vnd', value: 10e6, mode: 'inferred', raw: 'chục triệu' }); expect(o.rewritten).toEqual(['budget_max_vnd']); expect(o.guessed).toEqual([]);
  expect(val(withPlain('budget_min_vnd', 'chục triệu', '10 triệu'), 'budget_min_vnd')).toBe(10e6);
  expect(val(withPlain('budget_max_vnd', 'mười hai triệu rưỡi', '12,5 triệu'), 'budget_max_vnd')).toBe(12.5e6);
});
test('money the rules can read keeps the rule result', () => {
  const o = withPlain('budget_max_vnd', '8tr5', '8,05 triệu');
  expect(o.items[0]).toMatchObject({ value: 8.5e6, mode: 'explicit' }); expect(o.rewritten).toEqual([]);
});
test('an implausible monthly rent from the model stays vague', () => {
  for (const v of ['10', '10 nghìn', '10 tỷ', 'nhiều lắm']) {
    const o = withPlain('budget_max_vnd', 'chục triệu', v);
    expect(o.items).toEqual([]); expect(o.vague).toEqual([{ key: 'budget_max_vnd', raw: 'chục triệu' }]);
  }
});
test('days and hours: the words first, else the rewording, and code computes both', () => {
  expect(val(withPlain('viewing_date', 'thứ 7 này', '1/1'), 'viewing_date')).toBe('2026-12-19');
  const o = withPlain('viewing_date', 'ba bữa nữa', '3 ngày nữa'); expect(o.items[0]).toMatchObject({ value: '2026-12-20', mode: 'inferred', raw: 'ba bữa nữa' }); expect(o.rewritten).toEqual(['viewing_date']);
  expect(val(withPlain('viewing_time', 'chín giờ sáng', '9h sáng'), 'viewing_time')).toBe('09:00');
});
test('a day that does not exist, or an open one, is asked about whatever the model rewrote', () => {
  for (const [raw, plain] of [['31/2', '28/2'], ['ngày 31 tháng 2', '1/3'], ['cuối tuần', 'thứ 7 này'], ['qua Tết', ''], ['qua Tết', 'sau Tết']]) {
    const o = withPlain('viewing_date', raw, plain); expect(o.items).toEqual([]); expect(o.vague).toEqual([{ key: 'viewing_date', raw }]);
  }
});

const petOf = (raw: string, value?: unknown) => normalizePatch(nlu([{ key: 'pet', raw, mode: 'explicit', ...(value !== undefined && { value }) } as any]), THU, []);
test('pet: a question or the word "cho" is not a wish', () => {
  const pet = (raw: string) => val(petOf(raw), 'pet');
  expect(pet('nuôi chó được không')).toBe('dog'); expect(pet('nuôi mèo được không')).toBe('cat');
  expect(pet('pet friendly cho cat')).toBe('cat'); expect(pet('cho nuôi mèo')).toBe('cat'); expect(pet('dog')).toBe('dog');
  expect(pet('không nuôi mèo nữa')).toBe('none'); expect(pet('ko nuôi thú cưng')).toBe('none');
  expect(pet('nuoi cho')).toBe('dog'); expect(pet('cho nuoi meo')).toBe('cat'); expect(pet('chó và mèo')).toBe('both'); expect(pet('nuôi thú cưng')).toBe('both');
});
test('pet: the model value is used only when the words cannot be read, and is shown as a guess', () => {
  const o = petOf('bé corgi', 'dog'); expect(val(o, 'pet')).toBe('dog'); expect(o.guessed).toEqual(['pet']);
  expect(val(petOf('nuôi mèo', 'dog'), 'pet')).toBe('cat'); expect(petOf('nuôi mèo', 'dog').guessed).toEqual([]);
  expect(val(petOf('bé corgi', 'rabbit'), 'pet')).toBeUndefined();
});
test('bedrooms: the number of rooms wins over the head count', () => {
  const br = (raw: string) => val(normalizePatch(nlu([e('bedrooms', raw)]), THU, []), 'bedrooms');
  expect(br('4 người gồm 2 con nhỏ, cần căn 3 phòng ngủ')).toBe(3); expect(br('2 người lớn và 1 bé')).toBe(2);
  expect(br('hai phòng nghen con')).toBe(2); expect(br('2 bedrooms')).toBe(2);
});
test('areas: districts in the words are the whole answer; the model value only turns a neighbourhood into a district', () => {
  const a = (raw: string, value: string[]) => normalizePatch(nlu([{ key: 'areas', raw, value, mode: 'explicit' }]), THU, []);
  expect(val(a('Phú Nhuận', ['Phú Nhuận', 'Quận 7']), 'areas')).toEqual(['Phú Nhuận']); expect(a('Phú Nhuận', ['Phú Nhuận', 'Quận 7']).guessed).toEqual([]);
  expect(val(a('Thảo Điền', ['Thủ Đức']), 'areas')).toEqual(['Thủ Đức']); expect(a('Thảo Điền', ['Thủ Đức']).guessed).toEqual(['areas']);
});
test('a value read cleanly is not also asked about as vague', () => {
  const o = normalizePatch({ ...nlu([e('viewing_date', 'chủ nhật này')]), vague: [{ key: 'viewing_date', raw: 'chủ nhật này' }, { key: 'budget_max_vnd', raw: 'rẻ rẻ' }] }, THU, []);
  expect(o.vague).toEqual([{ key: 'budget_max_vnd', raw: 'rẻ rẻ' }]);
});
test('excluded districts are taken out of the stated areas and reported', () => {
  const o = normalizePatch({ ...nlu([e('areas', 'Quận 7 với Thủ Đức')]), exclude_areas: ['Quận 7', 'thủ đức'] }, THU, []);
  expect(val(o, 'areas')).toBeUndefined(); expect(o.vague).toEqual([]); expect(o.exclude).toEqual(['Quận 7', 'Thủ Đức']);
  const kept = normalizePatch({ ...nlu([e('areas', 'Bình Thạnh, Gò Vấp')]), exclude_areas: ['Gò Vấp'] }, THU, []);
  expect(val(kept, 'areas')).toEqual(['Bình Thạnh']);
});
test('districts given in separate entries are all kept, in order, once each', () => {
  const two = normalizePatch(nlu([e('areas', 'Bình Thạnh'), e('areas', 'Phú Nhuận'), e('areas', 'Bình Thạnh')]), THU, []);
  expect(two.items).toEqual([expect.objectContaining({ key: 'areas', value: ['Bình Thạnh', 'Phú Nhuận'], mode: 'explicit' })]);
  const mixed = normalizePatch(nlu([e('areas', 'Gò Vấp'), { ...e('areas', 'Thảo Điền'), value: ['Thủ Đức'] }]), THU, []);
  expect(mixed.items[0].value).toEqual(['Gò Vấp', 'Thủ Đức']); expect(mixed.guessed).toEqual(['areas']);
});

test('area words with no district spelled right: the nearest district is used as a guess, before the model\'s own list', () => {
  const typo = normalizePatch(nlu([e('areas', 'phú nhận dứi 11 chiệu')]), THU, []);
  expect(val(typo, 'areas')).toEqual(['Phú Nhuận']); expect(typo.guessed).toContain('areas'); expect(typo.vague).toEqual([]);
  expect(val(normalizePatch(nlu([e('areas', 'bthạnh or pn')]), THU, []), 'areas')).toEqual(['Bình Thạnh', 'Phú Nhuận']);
  // the words win over a list the model made up
  expect(val(normalizePatch(nlu([{ key: 'areas', raw: 'phú nhận', value: ['Quận 1'], mode: 'explicit' }]), THU, []), 'areas')).toEqual(['Phú Nhuận']);
  // a district spelled right is not guessed around
  const exact = normalizePatch(nlu([e('areas', 'gò vấp')]), THU, []);
  expect(val(exact, 'areas')).toEqual(['Gò Vấp']); expect(exact.guessed).not.toContain('areas');
});
