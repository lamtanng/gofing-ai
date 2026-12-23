import { openDb, tx, wipe } from './db';
import { ALL_TABLES } from './schema';

const TABLES = ['app_state', 'listings', 'places', 'brief_criteria', 'user_state', 'sessions', 'messages', 'plans', 'subtasks',
  'confirmations', 'bookings', 'sent_messages', 'audit_log', 'llm_calls', 'turns'];

test('openDb creates every table', () => {
  const db = openDb(':memory:');
  const names = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as { name: string }[]).map((r) => r.name);
  expect(names).toEqual(expect.arrayContaining(TABLES));
});

test('schema is idempotent (re-running on the same db is safe)', () => {
  const db = openDb(':memory:');
  expect(() => openDb(':memory:', db)).not.toThrow();
});

test('bookings forbid double-booking the same slot', () => {
  const db = openDb(':memory:');
  const ins = db.prepare(`INSERT INTO bookings(id, listing_id, slot, user_id, confirmation_id, at) VALUES (?,?,?,?,?,?)`);
  ins.run('b1', 'L1', '2026-12-19T09:00:00+07:00', 'R1', 'c1', 'now');
  expect(() => ins.run('b2', 'L1', '2026-12-19T09:00:00+07:00', 'R2', 'c2', 'now')).toThrow(/UNIQUE/);
});

test('tx rolls back on error', () => {
  const db = openDb(':memory:');
  expect(() => tx(db, () => {
    db.prepare(`INSERT INTO app_state(key, value_json) VALUES ('a', '1')`).run();
    throw new Error('boom');
  })).toThrow('boom');
  expect(db.prepare(`SELECT COUNT(*) n FROM app_state`).get()).toMatchObject({ n: 0 });
});

test('wipe empties every table, keeping only the named app_state keys', () => {
  const db = openDb(':memory:');
  db.prepare(`INSERT INTO app_state(key, value_json) VALUES ('clock', '1'), ('viewer', '2')`).run();
  db.prepare(`INSERT INTO sessions(id, user_id, created_at) VALUES ('s', 'u', 't')`).run();
  wipe(db, ['clock']);
  expect(db.prepare(`SELECT key FROM app_state`).all()).toEqual([{ key: 'clock' }]);
  for (const t of ALL_TABLES.filter((t) => t !== 'app_state')) expect((db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as any).n).toBe(0);
});
test('a database created before error codes were logged still opens and logs them', () => {
  const db = openDb(':memory:'); db.exec('DROP TABLE llm_call_errors'); openDb(':memory:', db);
  expect(db.prepare('SELECT COUNT(*) n FROM llm_call_errors').get()).toEqual({ n: 0 });
});
