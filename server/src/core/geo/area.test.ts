import type { Place } from '@gofind/shared/contracts';
import { guessAreas, AREAS, findAreasInText, matchArea, normalizeArea, resolvePlace } from './area';

const P01: Place = { id: 'P01', name: 'Chợ Bến Thành', aliases: ['quận 1', 'q1', 'trung tâm'], lat: 10.7725, lng: 106.698 };
const P02: Place = { id: 'P02', name: 'Sân bay Tân Sơn Nhất', aliases: ['sân bay', 'TSN'], lat: 10.8185, lng: 106.6588 };

// ---- plan cases (verbatim) ----
test.each([['Q. Bình Thạnh', 'Bình Thạnh'], ['binh thanh', 'Bình Thạnh'], ['quận bình thạnh', 'Bình Thạnh'], ['PN', 'Phú Nhuận'],
  ['q1', 'Quận 1'], ['Quận 1', 'Quận 1'], ['quận 3', 'Quận 3'], ['Thủ Đức', 'Thủ Đức'], ['Gò Vấp', 'Gò Vấp']])('%s', (t, e) => expect(normalizeArea(t)).toBe(e));
test('listing area spelled differently still matches', () => {
  expect(matchArea('Q. Bình Thạnh', ['Bình Thạnh'])).toBe(true);
  expect(matchArea('Binh Thanh', ['Bình Thạnh', 'Phú Nhuận'])).toBe(true);
  expect(matchArea('Quận 3', ['Bình Thạnh'])).toBe(false);
});
test('areas in sentence', () => expect(findAreasInText('căn ở Bình Thạnh hoặc Phú Nhuận, gần quận 1')).toEqual(['Bình Thạnh', 'Phú Nhuận', 'Quận 1']));
test('place via alias', () => expect(resolvePlace('quận 1', [P01])).toEqual({ place_id: 'P01' }));
test('unknown place → no_data', () => expect(resolvePlace('Landmark 81', [P01])).toEqual({ no_data: true, raw: 'Landmark 81' }));

// ---- edge cases ----
test('table has the 24 HCMC districts with unique canonical names', () => {
  expect(AREAS).toHaveLength(24);
  expect(new Set(AREAS).size).toBe(24);
});

test.each([
  ['Q.1', 'Quận 1'], ['Q1', 'Quận 1'], ['q. 1', 'Quận 1'], ['quan 1', 'Quận 1'], ['Quận 01', 'Quận 1'], ['District 1', 'Quận 1'],
  ['Q.10', 'Quận 10'], ['quận 12', 'Quận 12'], ['Q. Bình Thạnh, TP.HCM', 'Bình Thạnh'], ['BÌNH THẠNH', 'Bình Thạnh'],
  ['Q.BT', 'Bình Thạnh'], ['bt', 'Bình Thạnh'], ['gv', 'Gò Vấp'], ['TB', 'Tân Bình'], ['td', 'Thủ Đức'],
  ['TP. Thủ Đức', 'Thủ Đức'], ['thu duc', 'Thủ Đức'], ['Huyện Nhà Bè', 'Nhà Bè'], ['H. Củ Chi', 'Củ Chi'], ['hoc mon', 'Hóc Môn'],
  ['Tân Phú', 'Tân Phú'], ['binh tan', 'Bình Tân'], ['Bình Chánh', 'Bình Chánh'], ['Cần Giờ', 'Cần Giờ'],
  ['  phu   nhuan ', 'Phú Nhuận'], ['Quận Phú Nhuận', 'Phú Nhuận'],
])('variant %s → %s', (t, e) => expect(normalizeArea(t)).toBe(e));

test.each([['Quận 13'], ['Q.0'], ['Dĩ An'], [''], ['Landmark 81'], ['2PN']])('not a district: %s → null', (t) => expect(normalizeArea(t)).toBeNull());

test('numbered districts do not swallow each other', () => {
  expect(matchArea('Quận 10', ['Quận 1'])).toBe(false);
  expect(matchArea('Quận 1', ['Quận 12'])).toBe(false);
  expect(matchArea('Q.12', ['quận 12'])).toBe(true);
});

test('Bình Tân vs Tân Bình vs Bình Thạnh are distinct', () => {
  expect(matchArea('Bình Tân', ['Tân Bình'])).toBe(false);
  expect(matchArea('Bình Tân', ['Bình Thạnh'])).toBe(false);
  expect(findAreasInText('Tân Bình Tân Phú')).toEqual(['Tân Bình', 'Tân Phú']);
});

test('wanted list may itself be spelled loosely', () => expect(matchArea('Bình Thạnh', ['q. binh thanh'])).toBe(true));

test('area outside the table still matches itself after folding', () => {
  expect(matchArea('Dĩ An', ['di an'])).toBe(true);
  expect(matchArea('Dĩ An', ['Bình Thạnh'])).toBe(false);
});

test('empty wanted list matches nothing', () => expect(matchArea('Bình Thạnh', [])).toBe(false));

test('sentence: no diacritics, q-number forms, dedup, order of appearance', () => {
  expect(findAreasInText('tim can o q.3 hoac quan 10, hoac Q3')).toEqual(['Quận 3', 'Quận 10']);
  expect(findAreasInText('phu nhuan hay binh thanh deu duoc')).toEqual(['Phú Nhuận', 'Bình Thạnh']);
});

test('sentence: "2PN" / "2 pn" (bedrooms) is not Phú Nhuận; abbreviations need a q prefix', () => {
  expect(findAreasInText('cần căn 2PN, 2 pn cũng được, ngân sách 12tr')).toEqual([]);
  expect(findAreasInText('ở q.pn hoặc q bt')).toEqual(['Phú Nhuận', 'Bình Thạnh']);
});

test('sentence: numbers that are not districts', () => expect(findAreasInText('giá 11 triệu, 62m2, quận 15')).toEqual([]));

test('place: name and alias, case/diacritics-insensitive', () => {
  expect(resolvePlace('cho ben thanh', [P01, P02])).toEqual({ place_id: 'P01' });
  expect(resolvePlace('SÂN BAY', [P01, P02])).toEqual({ place_id: 'P02' });
  expect(resolvePlace('tsn', [P01, P02])).toEqual({ place_id: 'P02' });
});

test('place: district spelling variants map through the area table', () => {
  expect(resolvePlace('Q.1', [P01])).toEqual({ place_id: 'P01' });
  expect(resolvePlace('quan 01', [P01])).toEqual({ place_id: 'P01' });
});

test('place: leading preposition is ignored', () => {
  expect(resolvePlace('gần chợ Bến Thành', [P01])).toEqual({ place_id: 'P01' });
  expect(resolvePlace('tới quận 1', [P01])).toEqual({ place_id: 'P01' });
});

test('place: no partial guessing', () => {
  expect(resolvePlace('trung tâm thương mại Vạn Hạnh', [P01])).toEqual({ no_data: true, raw: 'trung tâm thương mại Vạn Hạnh' });
  expect(resolvePlace('quận 10', [P01])).toEqual({ no_data: true, raw: 'quận 10' });
  expect(resolvePlace('chợ', [P01])).toEqual({ no_data: true, raw: 'chợ' });
  expect(resolvePlace('', [P01])).toEqual({ no_data: true, raw: '' });
  expect(resolvePlace('quận 1', [])).toEqual({ no_data: true, raw: 'quận 1' });
});

test('guessAreas: a district written one letter off, squeezed together or by its initials, inside words already known to be about an area', () => {
  expect(guessAreas('phú nhận dứi 11 chiệu')).toEqual(['Phú Nhuận']);
  expect(guessAreas('bthạnh or pn')).toEqual(['Bình Thạnh', 'Phú Nhuận']);
  expect(guessAreas('govap')).toEqual(['Gò Vấp']);
  expect(guessAreas('tan bin, thủ đưc')).toEqual(['Tân Bình', 'Thủ Đức']);
});
test('guessAreas never picks between two districts, and "2 pn" is a number of bedrooms', () => {
  expect(guessAreas('binh hanh')).toEqual([]); // Bình Thạnh and Bình Chánh are both one letter away
  expect(guessAreas('2 pn gần trung tâm')).toEqual([]);
  expect(guessAreas('chỗ nào cũng được')).toEqual([]);
});
