import { extractFeatures, FEATURES } from './features';

test('features from description, in fixed order', () =>
  expect(extractFeatures('Chính chủ, gọi 090 123 4567. Có ban công, thang máy.')).toEqual(['ban công', 'thang máy']));
test('fixed feature list', () =>
  expect(FEATURES).toEqual(['ban công', 'thang máy', 'nội thất', 'máy giặt', 'chỗ để xe', 'bảo vệ', 'gần chợ']));
test('no-diacritics and variants', () =>
  expect(extractFeatures('Full noi that, co may giat rieng, ham de xe, bao ve 24/7, gan cho')).toEqual(['nội thất', 'máy giặt', 'chỗ để xe', 'bảo vệ', 'gần chợ']));
test('empty description → []', () => expect(extractFeatures('')).toEqual([]));
test('negated amenities do not count', () =>
  expect(extractFeatures('có thang máy, không có máy giặt, ko ban công, chưa có bảo vệ')).toEqual(['thang máy']));
