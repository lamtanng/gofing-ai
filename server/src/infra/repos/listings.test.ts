import { openDb } from '../db/db';
import { createListingsRepo } from './listings';
import { L, P01 } from '../../../test/fixtures/listings';

test('upsert stores indexed columns and raw JSON; hashes kept separately', () => {
  const db = openDb(':memory:');
  const r = createListingsRepo(db);
  r.upsert(L, ['h1']);
  expect(db.prepare(`SELECT area, price_vnd, owner_id FROM listings`).get()).toMatchObject({ area: 'Bình Thạnh', price_vnd: 11500000, owner_id: 'U045' });
  expect(r.byId('L001')).toEqual(L); expect(r.hashesOf('L001')).toEqual(['h1']); expect(r.hashesOf('nope')).toEqual([]);
  r.upsertPlace(P01); r.clear();
  expect(r.all()).toEqual([]); expect(r.places()).toEqual([]);
});
