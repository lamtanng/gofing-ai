import { openDb } from '../db/db';
import { createConfirmationsRepo } from './confirmations';

const row = { id: 'c1', action: 'book_viewing', params_json: '{"a":1}', params_hash: 'h', token: 't', expires_at: 'e',
  used_at: null, status: 'pending', linked_to: null, options_json: null, editable_json: '["slot"]', created_at: 'now' };

test('insert/get/update/listPending', () => {
  const r = createConfirmationsRepo(openDb(':memory:'));
  r.insert(row);
  expect(r.get('c1')).toMatchObject({ id: 'c1', token: 't' });
  r.update('c1', { token: 't2', status: 'used', used_at: 'later' });
  expect(r.get('c1')).toMatchObject({ token: 't2', status: 'used', used_at: 'later' });
  expect(r.listPending()).toEqual([]);
});
test('audit is append-only and readable in order', () => {
  const r = createConfirmationsRepo(openDb(':memory:'));
  r.audit({ at: '1', actor: { role: 'renter', user_id: 'R1' }, action: 'book_viewing', confirmation_id: 'c1', event: 'create' });
  r.audit({ at: '2', actor: { role: 'renter', user_id: 'R1' }, action: 'book_viewing', confirmation_id: 'c1', event: 'reject', reason: 'used' });
  expect(r.auditAll().map((a) => [a.event, a.reason])).toEqual([['create', null], ['reject', 'used']]);
});
