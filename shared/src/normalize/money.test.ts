import { parseMoney, formatVnd } from './money';

test.each([
  ['tối đa 12 triệu', { max: 12_000_000, approx: false }],
  ['12 triệu', { max: 12_000_000, approx: false }], // bare amount = ceiling
  ['dưới 10 củ', { max: 10_000_000, approx: false }],
  ['không quá 12tr5', { max: 12_500_000, approx: false }],
  ['12 triệu rưỡi', { max: 12_500_000, approx: false }],
  ['1 tỏi 2', { max: 1_200_000_000, approx: false }],
  ['2 tỷ', { max: 2_000_000_000, approx: false }],
  ['500k', { max: 500_000, approx: false }],
  ['800 nghìn', { max: 800_000, approx: false }],
  ['10-12tr', { min: 10_000_000, max: 12_000_000, approx: false }],
  ['từ 8 đến 10 triệu', { min: 8_000_000, max: 10_000_000, approx: false }],
  ['trên 5 triệu', { min: 5_000_000, approx: false }],
  ['khoảng 10 củ', { min: 9_000_000, max: 11_000_000, approx: true }], // khoảng/tầm → ±10%
  ['tầm 9tr', { min: 8_100_000, max: 9_900_000, approx: true }],
])('%s', (t, exp) => expect(parseMoney(t)).toMatchObject(exp));

test('no money', () => expect(parseMoney('2 phòng ngủ')).toBeNull());

test('format', () => {
  expect(formatVnd(12_000_000)).toBe('12 triệu');
  expect(formatVnd(11_500_000)).toBe('11,5 triệu');
  expect(formatVnd(1_200_000_000)).toBe('1,2 tỷ');
  expect(formatVnd(500_000)).toBe('500 nghìn');
});

// Edge cases beyond the plan: tokens that look like money but are not, and decimal forms.
test('size in m2 is not money', () => expect(parseMoney('62m2')).toBeNull());
test('"tới" as range word is not "tỏi"', () =>
  expect(parseMoney('từ 8 tới 10 triệu')).toMatchObject({ min: 8_000_000, max: 10_000_000 }));
test('fraction after unit is not taken from a following count', () =>
  expect(parseMoney('12 triệu 2 phòng ngủ')).toMatchObject({ max: 12_000_000 }));
test('decimal with comma or dot', () => {
  expect(parseMoney('12,5 triệu')).toMatchObject({ max: 12_500_000 });
  expect(parseMoney('12.5tr')).toMatchObject({ max: 12_500_000 });
});
test('plain VND with thousand separators or đồng', () => {
  expect(parseMoney('tối đa 12.000.000đ')).toMatchObject({ max: 12_000_000 });
  expect(parseMoney('dưới 12000000 đồng')).toMatchObject({ max: 12_000_000 });
});
test('"trở lên" makes it a minimum', () => expect(parseMoney('10 triệu trở lên')).toMatchObject({ min: 10_000_000 }));
test('amount inside a longer sentence', () =>
  expect(parseMoney('tìm căn Bình Thạnh tối đa 12 triệu, 2 phòng ngủ')).toMatchObject({ max: 12_000_000 }));
test.each([['15 chai', 15e6], ['12 chai rưỡi', 12.5e6]])('slang %s', (t, max) => expect(parseMoney(t)?.max).toBe(max));
