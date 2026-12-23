import { openDb, type Db } from '../db/db';
import { createActionGate } from './actionGate';

const T0 = new Date('2026-12-17T03:00:00Z');
let real = T0;
let calls: unknown[] = [];
let db: Db;

beforeEach(() => { db = openDb(':memory:'); real = T0; calls = []; });

const gate = () => createActionGate({
  db, realNow: () => real, actor: () => ({ role: 'renter', user_id: 'R1' }),
  executors: { book_viewing: (p) => (calls.push(p), 'B1'), send_message: (p) => (calls.push(p), 'M1') },
});
const events = () => (db.prepare(`SELECT event, reason FROM audit_log ORDER BY id`).all() as any[]).map((r) => r.event);

test('execute uses params stored in DB, once', () => {
  const g = gate();
  const c = g.create('book_viewing', { listing_id: 'L1', slot: '2026-12-19T09:00:00+07:00' });
  expect(g.execute(c.id, c.token)).toEqual({ ok: true, result: 'B1' });
  expect(g.execute(c.id, c.token)).toEqual({ ok: false, reason: 'used' });
  expect(calls).toEqual([{ listing_id: 'L1', slot: '2026-12-19T09:00:00+07:00' }]);
});

test('edit issues new token and invalidates old', () => {
  const g = gate();
  const c = g.create('book_viewing', { listing_id: 'L1', slot: '2026-12-19T09:00:00+07:00' });
  const c2 = g.edit(c.id, { slot: '2026-12-19T15:00:00+07:00' });
  expect(c2.token).not.toBe(c.token);
  expect(g.execute(c.id, c.token)).toEqual({ ok: false, reason: 'invalid_token' });
  expect(g.execute(c.id, c2.token).ok).toBe(true);
  expect(calls.at(-1)).toMatchObject({ slot: '2026-12-19T15:00:00+07:00' });
});

test('expires after 10 minutes real time', () => {
  const g = gate();
  const c = g.create('book_viewing', { listing_id: 'L1', slot: 'x' });
  real = new Date(T0.getTime() + 10 * 60e3 + 1);
  expect(g.execute(c.id, c.token)).toEqual({ ok: false, reason: 'expired' });
  expect(calls).toHaveLength(0);
});

test('tampered params rejected', () => {
  const g = gate();
  const c = g.create('book_viewing', { listing_id: 'L1', slot: 'x' });
  db.prepare(`UPDATE confirmations SET params_json=? WHERE id=?`).run(JSON.stringify({ listing_id: 'L9', slot: 'x' }), c.id);
  expect(g.execute(c.id, c.token)).toEqual({ ok: false, reason: 'hash_mismatch' });
  expect(calls).toHaveLength(0);
});

test('financial actions blocked and audited', () => {
  expect(() => gate().create('deposit', { amount: 1 })).toThrow(/blocked/);
  expect(events()).toEqual(['reject']);
});

test('linked message waits for booking and re-renders slot on booking edit', () => {
  const g = gate();
  const b = g.create('book_viewing', { listing_id: 'L1', slot: '2026-12-19T09:00:00+07:00' });
  const m = g.create('send_message', { listing_id: 'L1', text_template: 'Hẹn xem lúc {{slot}}', text: '' }, { linked_to: b.id });
  expect(m.params.text).toBe('Hẹn xem lúc T7 19/12 09:00');
  expect(g.execute(m.id, m.token)).toEqual({ ok: false, reason: 'dependency_pending' });
  g.edit(b.id, { slot: '2026-12-19T15:00:00+07:00' });
  const m2 = g.listPending().find((x) => x.id === m.id)!;
  expect(m2.params.text).toBe('Hẹn xem lúc T7 19/12 15:00');
  expect(m2.token).not.toBe(m.token);
  const b2 = g.listPending().find((x) => x.id === b.id)!;
  expect(g.execute(b.id, b2.token).ok).toBe(true);
  expect(g.execute(m.id, m2.token)).toEqual({ ok: true, result: 'M1' });
  expect(calls.at(-1)).toMatchObject({ text: 'Hẹn xem lúc T7 19/12 15:00' });
});

test('audit records every event incl. rejects', () => {
  const g = gate();
  const c = g.create('book_viewing', { listing_id: 'L1', slot: 'x' });
  g.execute(c.id, 'wrong');
  const c2 = g.edit(c.id, { note: 'đi 2 người' });
  g.execute(c.id, c2.token);
  expect(events()).toEqual(['create', 'reject', 'edit', 'execute']);
});

// Edge cases beyond the plan
test('editing a non-editable param is refused', () => {
  const g = gate();
  const c = g.create('book_viewing', { listing_id: 'L1', slot: 'x' });
  expect(() => g.edit(c.id, { listing_id: 'L9' })).toThrow(/not editable/);
});
test('invalid params refused at create', () => expect(() => gate().create('book_viewing', { slot: 'x' } as any)).toThrow(/invalid params/));
test('cancelled confirmation cannot execute', () => {
  const g = gate();
  const c = g.create('book_viewing', { listing_id: 'L1', slot: 'x' });
  g.cancel(c.id);
  expect(g.execute(c.id, c.token)).toEqual({ ok: false, reason: 'cancelled' });
});
test('unknown id → not_found', () => expect(gate().execute('nope', 't')).toEqual({ ok: false, reason: 'not_found' }));
test('executor failure (e.g. slot already booked) rolls back and is reported', () => {
  const g = createActionGate({ db, realNow: () => real, actor: () => ({ role: 'renter', user_id: 'R1' }),
    executors: { book_viewing: () => { throw new Error('UNIQUE constraint failed'); }, send_message: () => 'M' } });
  const c = g.create('book_viewing', { listing_id: 'L1', slot: 'x' });
  expect(g.execute(c.id, c.token)).toEqual({ ok: false, reason: 'executor_failed' });
  expect(g.listPending().map((x) => x.id)).toEqual([c.id]); // still pending, can retry after editing
});
test('editing the message text keeps {{slot}} linkage', () => {
  const g = gate();
  const b = g.create('book_viewing', { listing_id: 'L1', slot: '2026-12-19T09:00:00+07:00' });
  const m = g.create('send_message', { listing_id: 'L1', text_template: 'Hẹn {{slot}}', text: '' }, { linked_to: b.id });
  g.edit(m.id, { text: 'Chào anh, em xem lúc T7 19/12 09:00 nhé' });
  g.edit(b.id, { slot: '2026-12-19T15:00:00+07:00' });
  expect(g.listPending().find((x) => x.id === m.id)!.params.text).toBe('Chào anh, em xem lúc T7 19/12 15:00 nhé');
});
test('card exposes editable fields and options but options are not hashed', () => {
  const g = gate();
  const c = g.create('book_viewing', { listing_id: 'L1', slot: 'x' }, { options: { slots: ['x', 'y'] } });
  expect(c.editable).toEqual(['slot', 'note']);
  expect(c.options).toEqual({ slots: ['x', 'y'] });
  expect(g.execute(c.id, c.token).ok).toBe(true);
});

test('executor receives the confirmation id alongside the DB params', () => {
  const seen: string[] = [];
  const g = createActionGate({
    db, realNow: () => real, actor: () => ({ role: 'renter', user_id: 'R1' }),
    executors: { book_viewing: (_p, id) => (seen.push(id), 'B'), send_message: () => 'M' },
  });
  const c = g.create('book_viewing', { listing_id: 'L1', slot: '2026-12-19T09:00:00+07:00' });
  g.execute(c.id, c.token);
  expect(seen).toEqual([c.id]);
});

test('cancelling a booking card also cancels the linked message card (it could never run)', () => {
  const g = gate();
  const b = g.create('book_viewing', { listing_id: 'L1', slot: '2026-12-19T09:00:00+07:00' });
  const m = g.create('send_message', { listing_id: 'L1', text_template: 'Hẹn {{slot}}', text: '' }, { linked_to: b.id });
  g.cancel(b.id);
  expect(g.get(m.id)!.status).toBe('cancelled'); expect(g.execute(m.id, m.token)).toEqual({ ok: false, reason: 'cancelled' });
});
