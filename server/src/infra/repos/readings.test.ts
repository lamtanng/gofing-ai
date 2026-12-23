import { openDb, type Db } from '../db/db';
import { createReadingsRepo } from './readings';

let db: Db;
beforeEach(() => { db = openDb(':memory:'); });

test('the reading of a turn is kept per task and turn, as it was given', () => {
  const r = createReadingsRepo(db);
  r.save('T1', 1, 'model', '{"intent":"search"}', '{"intent":"search","goals":["search"]}');
  r.save('T1', 2, 'rule', '{"intent":"select"}', '{"intent":"select"}');
  r.save('T2', 1, 'model', '{"intent":"book"}', '{"intent":"book"}');
  expect(r.byTask('T1')).toEqual([
    { turn: 1, source: 'model', model: { intent: 'search' }, final: { intent: 'search', goals: ['search'] } },
    { turn: 2, source: 'rule', model: { intent: 'select' }, final: { intent: 'select' } },
  ]);
  expect(r.byTask('T9')).toEqual([]);
});
test('a turn read twice keeps the last reading; text that is not JSON is kept as text', () => {
  const r = createReadingsRepo(db);
  r.save('T1', 1, 'model', '{"intent":"search"}', '{"intent":"search"}');
  r.save('T1', 1, 'model', 'not json', '{"intent":"select"}');
  expect(r.byTask('T1')).toEqual([{ turn: 1, source: 'model', model: 'not json', final: { intent: 'select' } }]);
});
