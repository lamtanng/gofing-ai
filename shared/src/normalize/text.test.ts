import { fold } from './text';

test('fold removes Vietnamese diacritics, đ → d, lowercases', () => {
  expect(fold('Tối Đa 12 Triệu Rưỡi')).toBe('toi da 12 trieu ruoi');
  expect(fold('Quận Bình Thạnh')).toBe('quan binh thanh');
  expect(fold('THỨ BẢY')).toBe('thu bay');
});
test('fold collapses whitespace and keeps digits/punctuation', () => {
  expect(fold('  12tr5 ,  10-12  ')).toBe('12tr5 , 10-12');
});
