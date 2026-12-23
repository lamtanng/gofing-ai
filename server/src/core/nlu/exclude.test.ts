import { excludedAreas } from './exclude';

test('districts after "trừ" or "không thích" are excluded', () => {
  expect(excludedAreas('2 phòng ngủ dưới 12 triệu, ở đâu cũng được trừ Quận 7 với Thủ Đức')).toEqual(['Quận 7', 'Thủ Đức']);
  expect(excludedAreas('à mình không thích Gò Vấp luôn')).toEqual(['Gò Vấp']);
  expect(excludedAreas('ngoại trừ Quận 7, Thủ Đức')).toEqual(['Quận 7', 'Thủ Đức']);
  expect(excludedAreas('o dau cung duoc tru quan 7')).toEqual(['Quận 7']);
});
test('what follows the exclusion in another clause is not excluded', () => {
  expect(excludedAreas('không thích Gò Vấp, lấy Bình Thạnh')).toEqual(['Gò Vấp']);
  expect(excludedAreas('trừ Gò Vấp thì Bình Thạnh hay Phú Nhuận đều được')).toEqual(['Gò Vấp']);
});
test('words that only look like an exclusion are not one', () => {
  expect(excludedAreas('gần trụ sở Quận 1')).toEqual([]);
  expect(excludedAreas('Bình Thạnh nè, Gò Vấp cũng được')).toEqual([]);
  expect(excludedAreas('tìm nhà ở Gò Vấp')).toEqual([]);
});
