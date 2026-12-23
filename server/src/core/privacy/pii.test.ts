import { scrubPii } from './pii';

test('scrub pii', () => {
  const r = scrubPii('sđt mình 0912345678, mail a@b.com, cccd 012345678901, stk 1903456789012');
  expect(r.text).toBe('sđt mình [SĐT], mail [EMAIL], cccd [CCCD], stk [STK]');
  expect(r.found).toEqual(['phone', 'email', 'id_number', 'bank_account']);
});
test('scrub keeps money', () => expect(scrubPii('tối đa 12000000 đồng').text).toBe('tối đa 12000000 đồng'));
test('scrub keeps normal search text untouched', () => {
  const t = 'Tìm căn Bình Thạnh tối đa 12 triệu, 2 phòng ngủ, thứ 7 này 9h';
  expect(scrubPii(t)).toEqual({ text: t, found: [] });
});
test('9-digit CMND only after a keyword', () => {
  expect(scrubPii('cmnd 123456789').text).toBe('cmnd [CCCD]');
  expect(scrubPii('mã 123456789').text).toBe('mã 123456789');
});
test('phone with +84 and separators', () => expect(scrubPii('gọi +84 91 234 5678 nhé').text).toBe('gọi [SĐT] nhé'));
test('"số tài khoản" keyword', () => expect(scrubPii('số tài khoản: 0123456789012').text).toBe('số tài khoản: [STK]'));
test('found lists each kind once', () => expect(scrubPii('0912345678 và 0987654321').found).toEqual(['phone']));
