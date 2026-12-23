import { openDb } from '../db/db';
import { createCommitLogRepo } from './commitLog';

test('book → bookedKeys uses listing|slot; double booking throws UNIQUE', () => {
  const r = createCommitLogRepo(openDb(':memory:'));
  r.book({ id: 'B1', listing_id: 'L1', slot: '2026-12-19T09:00:00+07:00', user_id: 'R1', confirmation_id: 'C1', at: 't' });
  expect([...r.bookedKeys()]).toEqual(['L1|2026-12-19T09:00:00+07:00']);
  expect(() => r.book({ id: 'B2', listing_id: 'L1', slot: '2026-12-19T09:00:00+07:00', user_id: 'R2', confirmation_id: 'C2', at: 't' })).toThrow(/UNIQUE/);
  expect(r.bookings('R1')).toHaveLength(1); expect(r.bookings('R2')).toHaveLength(0);
});
test('sent messages recorded per user; clear wipes both tables', () => {
  const r = createCommitLogRepo(openDb(':memory:'));
  r.sendMessage({ id: 'M1', listing_id: 'L1', text: 'Chào', user_id: 'R1', confirmation_id: 'C2', at: 't' });
  expect(r.messages('R1')).toMatchObject([{ id: 'M1', text: 'Chào' }]);
  r.clear(); expect(r.messages('R1')).toEqual([]); expect([...r.bookedKeys()]).toEqual([]);
});
