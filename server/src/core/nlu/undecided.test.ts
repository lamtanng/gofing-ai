import { undecidedAmounts } from './undecided';

test.each([['phân vân 10 hay 13 triệu', [10e6, 13e6]], ['13 triệu hoặc 10 triệu', [10e6, 13e6]], ['9,5 hay 11tr', [9.5e6, 11e6]], ['10 củ hay là 12 củ', [10e6, 12e6]]])('%s', (t, w) => expect(undecidedAmounts(t)).toEqual(w));
test.each(['13 triệu', 'từ 10 đến 13 triệu', 'Quận 3 hay Quận 7 dưới 12 triệu', '2 hay 3 phòng', 'lương 40 triệu nên thuê 12 triệu', '10 hay 10 triệu'])('not two amounts: %s', (t) => expect(undecidedAmounts(t)).toBeNull());
