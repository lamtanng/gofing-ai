import { isViewingDay, resolveDateTime, slotLabel, vnParts, toVnIso } from './date';

const THU = new Date('2026-12-17T10:00:00+07:00');
const SAT = new Date('2026-12-19T08:00:00+07:00');
const SUN = new Date('2026-12-20T10:00:00+07:00');

test('thứ 7 này từ thứ 5', () => expect(resolveDateTime('thứ 7 này', THU)).toMatchObject({ date: '2026-12-19', vague: false }));
test('thứ 7 này khi hôm nay là T7: hôm nay, dự phòng T7 sau', () =>
  expect(resolveDateTime('thứ bảy này', SAT)).toMatchObject({ date: '2026-12-19', alt_date: '2026-12-26' }));
test('thứ 7 này khi hôm nay là CN: T7 kế tiếp', () => expect(resolveDateTime('t7 này', SUN)).toMatchObject({ date: '2026-12-26' }));
test('thứ 7 tuần sau', () => expect(resolveDateTime('thứ 7 tuần sau', THU)?.date).toBe('2026-12-26'));
test('mai 9h', () => expect(resolveDateTime('mai 9h', THU)).toMatchObject({ date: '2026-12-18', time: '09:00' }));
test('mốt', () => expect(resolveDateTime('mốt', THU)?.date).toBe('2026-12-19'));
test('3h chiều', () => expect(resolveDateTime('3h chiều', THU)?.time).toBe('15:00'));
test('15h30', () => expect(resolveDateTime('15h30', THU)?.time).toBe('15:30'));
test('9 giờ sáng', () => expect(resolveDateTime('9 giờ sáng', THU)?.time).toBe('09:00'));
test('buổi chiều thành khoảng giờ', () =>
  expect(resolveDateTime('chiều thứ 7', THU)).toMatchObject({ date: '2026-12-19', time_range: ['13:00', '18:00'] }));
test('dd/mm', () => expect(resolveDateTime('20/12', THU)?.date).toBe('2026-12-20'));
test('dd/mm đã qua thì sang năm sau', () => expect(resolveDateTime('5/1', THU)?.date).toBe('2027-01-05'));
test('chủ nhật', () => expect(resolveDateTime('chủ nhật', THU)?.date).toBe('2026-12-20'));
test('cuối tuần là mơ hồ', () =>
  expect(resolveDateTime('cuối tuần', THU)).toMatchObject({ vague: true, date: '2026-12-19', alt_date: '2026-12-20' }));
test('explain có thứ và ngày', () => expect(resolveDateTime('thứ 7 này', THU)?.explain).toBe('Thứ 7, 19/12/2026'));
test('slot label', () => expect(slotLabel('2026-12-19T09:00:00+07:00')).toBe('T7 19/12 09:00'));
test('không có ngày', () => expect(resolveDateTime('2 phòng ngủ', THU)).toBeNull());

// Edge cases beyond the plan
test('hôm nay', () => expect(resolveDateTime('hôm nay', THU)?.date).toBe('2026-12-17'));
test('7h tối', () => expect(resolveDateTime('7h tối', THU)?.time).toBe('19:00'));
test('12h chiều stays 12:00 (no +12 for 12)', () => expect(resolveDateTime('12h chiều', THU)?.time).toBe('12:00'));
test('"một" (one) is not "mốt" (day after tomorrow) even though both fold to "mot"', () =>
  expect(resolveDateTime('một phòng ngủ', THU)).toBeNull());
test('"tới quận 1" / "tối đa" are not evening', () => {
  expect(resolveDateTime('quãng đường tới quận 1, thứ 7 này', THU)).toMatchObject({ date: '2026-12-19' });
  expect(resolveDateTime('quãng đường tới quận 1, thứ 7 này', THU)?.time_range).toBeUndefined();
  expect(resolveDateTime('tối đa 12 triệu', THU)).toBeNull();
});
test('thứ 7 tuần tới = tuần sau, not evening', () =>
  expect(resolveDateTime('thứ 7 tuần tới', THU)).toMatchObject({ date: '2026-12-26' }));
test('no-diacritics input works', () => expect(resolveDateTime('thu 7 nay 3h chieu', THU)).toMatchObject({ date: '2026-12-19', time: '15:00' }));
test('explain includes time when present', () =>
  expect(resolveDateTime('thứ 7 này 9h', THU)?.explain).toBe('Thứ 7, 19/12/2026 lúc 09:00'));
test('"thứ 2" from Thursday means next Monday', () => expect(resolveDateTime('thứ 2', THU)?.date).toBe('2026-12-21'));
test('UTC instant is read in VN time (23:30Z is next day 06:30 VN)', () =>
  expect(vnParts(new Date('2026-12-17T23:30:00Z'))).toMatchObject({ y: 2026, m: 12, d: 18, weekday: 5, hh: 6, mm: 30 }));
test('"2 phòng ngủ, 62m2" has no date/time', () => expect(resolveDateTime('2 phòng ngủ, 62m2', THU)).toBeNull());
test('price "12tr5" is not a time', () => expect(resolveDateTime('tối đa 12tr5', THU)).toBeNull());
test('toVnIso builds slot ISO', () => expect(toVnIso('2026-12-19', '09:00')).toBe('2026-12-19T09:00:00+07:00'));
test('slotLabel for Sunday uses CN', () => expect(slotLabel('2026-12-20T10:00:00+07:00')).toBe('CN 20/12 10:00'));
test.each(['đổi sang thứ 3 nha', 'sang thứ 3', 'doi sang thu 3', 'chuyen lich sang thu 3'])('"%s": "sang" means "to", not morning', (t) => {
  const r = resolveDateTime(t, THU)!; expect(r.date).toBeTruthy(); expect(r.time_range).toBeUndefined();
});
test.each(['sáng thứ 3', 'sang thu 3', 'thứ 3 buổi sang', 'đổi sang sáng thứ 3'])('"%s": still a morning', (t) => expect(resolveDateTime(t, THU)?.time_range?.[0]).toBe('08:00'));

test('English day names', () => {
  expect(resolveDateTime('book viewing căn đầu Saturday nha', THU)?.date).toBe('2026-12-19');
  expect(resolveDateTime('sunday', THU)).toMatchObject({ date: '2026-12-20', vague: false });
  expect(resolveDateTime('next monday', THU)?.date).toBe('2026-12-21');
});

// Thursday 2026-12-17 10:00 (+07:00)
const THU17 = new Date('2026-12-17T10:00:00+07:00');
test.each([['3 ngày nữa', '2026-12-20'], ['ngày 22', '2026-12-22'], ['ngày 5', '2027-01-05'], ['ngày 22 tháng 12', '2026-12-22'], ['20-12-2026', '2026-12-20'], ['29/2/2028', '2028-02-29'], ['14 ngày nữa', '2026-12-31']])(
  'date %s', (t, date) => expect(resolveDateTime(t, THU17)).toMatchObject({ date, vague: false }));
test.each(['31/2', '30/2/2027', '31/4', '31-02-2027', 'ngày 32', 'ngày 31 tháng 2', '29/2/2027'])('a day that does not exist is not a date: %s', (t) => expect(resolveDateTime(t, THU17)?.date).toBeUndefined());
test('"ngày 31" means the next month that has one', () => expect(resolveDateTime('ngày 31', new Date('2027-02-10T10:00:00+07:00'))?.date).toBe('2027-03-31'));
test.each([['18:00', '18:00'], ['8:30 sáng', '08:30'], ['9 rưỡi sáng', '09:30'], ['3h rưỡi chiều', '15:30'], ['2h kém 15 chiều', '13:45'], ['10 giờ kém 5', '09:55'], ['T7 19/12 15:30', '15:30']])(
  'time %s', (t, time) => expect(resolveDateTime(t, THU17)?.time).toBe(time));
test.each(['25:00', '10:75', '12 triệu rưỡi', '8-10-12 người'])('not a time or date: %s', (t) => expect(resolveDateTime(t, THU17)?.time).toBeUndefined());
test('a viewing day is today up to half a year ahead', () => {
  expect(['2026-12-16', '2026-12-17', '2027-01-05', '2027-12-15'].map((d) => isViewingDay(d, THU))).toEqual([false, true, true, false]);
});
