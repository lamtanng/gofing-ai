import { openDb } from '../db/db';
import { createListingService } from './listingService';
import { importDataset } from './importer';
import { L, P01 } from '../../../test/fixtures/listings';

let svc: ReturnType<typeof createListingService>;
beforeEach(() => { svc = createListingService(openDb(':memory:'), 's'); });

test('append overwrites same id, reports invalid records', () => {
  const r = importDataset(svc, { places: [P01], listings: [L, { id: 'BAD' }] }, 'append', { onReplace() {} });
  expect(r).toMatchObject({ listings: 1, places: 1 });
  expect(r.errors[0]).toMatchObject({ index: 1, id: 'BAD' });
});
test('replace clears first and calls hook', () => {
  let hooked = false; svc.upsertMany([{ ...L, id: 'L999' }]);
  importDataset(svc, { listings: [L] }, 'replace', { onReplace() { hooked = true; } });
  expect(svc.all().map((x) => x.id)).toEqual(['L001']); expect(hooked).toBe(true);
});
test('a bare array is treated as listings', () =>
  expect(importDataset(svc, [L], 'append', { onReplace() {} })).toMatchObject({ listings: 1, places: 0, errors: [] }));
test('non-object input → one error, nothing changed (even in replace mode)', () => {
  svc.upsertMany([L]);
  const r = importDataset(svc, 'nope', 'replace', { onReplace() { throw new Error('must not run'); } });
  expect(r.errors).toHaveLength(1); expect(svc.all()).toHaveLength(1);
});
test('error message names the bad fields', () => {
  const r = importDataset(svc, { listings: [{ ...L, pet_policy: 'fish' }] }, 'append', { onReplace() {} });
  expect(r.errors[0]).toMatchObject({ index: 0, id: 'L001' }); expect(r.errors[0].message).toContain('pet_policy');
});
test('bad place is reported with its own index', () => {
  const r = importDataset(svc, { places: [P01, { id: 'P2' }] }, 'append', { onReplace() {} });
  expect(r.places).toBe(1); expect(r.errors[0]).toMatchObject({ index: 1, id: 'P2' }); expect(r.errors[0].message).toMatch(/^places/);
});
