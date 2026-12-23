import { findPhones, maskPhone, maskPhonesInText, canViewFullPhone, phoneHash } from './phone';

test.each(['0901234567', '090 123 4567', '090.123.4567', '090-123-4567', '+84 90 123 4567', '+84901234567', '(+84) 901-234-567', '84901234567'])(
  'normalize %s', (raw) => expect(findPhones(`Gọi ${raw} nhé`)[0].normalized).toBe('0901234567'));

test('mask', () => expect(maskPhone('0901234567')).toBe('090****567'));
test('mask in text keeps context', () => expect(maskPhonesInText('LH 090.123.4567 (Minh)')).toBe('LH 090****567 (Minh)'));
test('mask +84 form normalizes to 0-form', () => expect(maskPhonesInText('Zalo +84.91.234.5678')).toBe('Zalo 091****678'));
test('mask several numbers in one text', () =>
  expect(maskPhonesInText('A 0901234567, B 0987.654.321')).toBe('A 090****567, B 098****321'));

test.each(['Giá 11.500.000đ', 'toạ độ 10.8012, 106.7003', 'diện tích 62m2, 2026-11-20', 'mã tin 12345678901234'])(
  'not a phone: %s', (t) => expect(findPhones(t)).toHaveLength(0));

test('only matching owner sees full', () => {
  expect(canViewFullPhone({ role: 'owner', user_id: 'U045', owner_id: 'U045' }, 'U045')).toBe(true);
  expect(canViewFullPhone({ role: 'owner', user_id: 'U099', owner_id: 'U099' }, 'U045')).toBe(false);
  expect(canViewFullPhone({ role: 'renter', user_id: 'R1' }, 'U045')).toBe(false);
  expect(canViewFullPhone({ role: 'guest', user_id: 'G1' }, 'U045')).toBe(false);
  expect(canViewFullPhone({ role: 'owner', user_id: 'U045' }, 'U045')).toBe(false); // owner without owner_id
});

test('hash stable, secret-dependent, does not contain the number', () => {
  expect(phoneHash('0901234567', 's')).toBe(phoneHash('0901234567', 's'));
  expect(phoneHash('0901234567', 's')).not.toBe(phoneHash('0901234567', 't'));
  expect(phoneHash('0901234567', 's')).not.toContain('0901234567');
});

// Final review: spellings that used to slip through.
test.each(['090 - 123 - 4567', '84 901 234 567', '+84  901234567', '0901  234  567', '(84) 901 234 567'])(
  'wider separators: %s', (raw) => expect(findPhones(`LH ${raw} nhé`)[0]?.normalized).toBe('0901234567'));
test.each([['028 3822 1234', '02838221234'], ['(028) 3822-1234', '02838221234'], ['+84 28 3822 1234', '02838221234']])(
  'landline %s', (raw, n) => expect(findPhones(`Bàn ${raw}.`)[0]?.normalized).toBe(n));
test('landline masked in text', () => expect(maskPhonesInText('Gọi 028 3822 1234')).toBe('Gọi 028****234'));
test('a mobile followed by another number is still found', () =>
  expect(maskPhonesInText('LH 0901234567 2 phòng')).toBe('LH 090****567 2 phòng'));
test.each(['Giá 8.400.000đ', '84 m2, 2 phòng', 'Giá 11 500 000 đ'])('still not a phone: %s', (t) => expect(findPhones(t)).toHaveLength(0));
