import { PLAN_TOOLS } from '../../core/planner/validate';
import { openDb } from '../../infra/db/db';
import { createActionGate } from '../../infra/gate/actionGate';
import { createListingService } from '../../infra/listings/listingService';
import { L } from '../../../test/fixtures/listings';
import { createTools } from './registry';

const NOW = new Date('2026-12-19T09:00:00+07:00');
function setup() {
  const db = openDb(':memory:');
  const svc = createListingService(db, 's');
  svc.upsertMany([{ ...L, id: 'X', viewing_slots: ['2026-12-19T08:00:00+07:00', '2026-12-19T10:00:00+07:00', '2026-12-19T15:00:00+07:00', '2026-12-20T09:00:00+07:00'] }]);
  const gate = createActionGate({ db, realNow: () => NOW, actor: () => ({ role: 'renter', user_id: 'R1' }), executors: { book_viewing: () => 'B', send_message: () => 'M' } });
  const tools = createTools({ svc, gate, now: () => NOW, bookedKeys: () => new Set(['X|2026-12-19T10:00:00+07:00']) });
  return { tools, gate };
}

// plan cases
test('commit tool cannot be run directly', () => expect(() => setup().tools.book_viewing.run({})).toThrow(/actionGate/));
test('slots tool hides past/booked', () =>
  expect(setup().tools['slots.available'].run({ ids: ['X'], date: '2026-12-19' })).toEqual({ X: ['2026-12-19T15:00:00+07:00'] }));

// edge cases
test('every tool a plan may name exists; risk tiers are right', () => {
  const { tools } = setup();
  for (const t of PLAN_TOOLS) expect(tools[t], t).toBeDefined();
  expect(tools.send_message.risk).toBe('commit'); expect(tools.deposit.risk).toBe('financial_legal');
  expect(tools['gate.createConfirmation'].risk).toBe('draft'); expect(tools['listings.query'].risk).toBe('read');
  for (const t of ['send_message', 'deposit', 'price_offer']) expect(() => tools[t].run({})).toThrow(/actionGate/);
});
test('gate.createConfirmation only creates a pending card; financial actions stay blocked', () => {
  const { tools, gate } = setup();
  const c = tools['gate.createConfirmation'].run({ action: 'book_viewing', params: { listing_id: 'X', slot: '2026-12-19T15:00:00+07:00' } }) as any;
  expect(c.status).toBe('pending'); expect(gate.listPending()).toHaveLength(1);
  expect(() => tools['gate.createConfirmation'].run({ action: 'deposit', params: { amount: 1 } })).toThrow(/blocked/);
});
test('unknown listing id → empty slot list, not a crash', () =>
  expect(setup().tools['slots.available'].run({ ids: ['NOPE'], date: '2026-12-19' })).toEqual({ NOPE: [] }));
test('pickBestWithSlot walks ranked ids and dates in order', () => {
  const { tools } = setup();
  expect(tools['rank.pickBestWithSlot'].run({ ids: ['NOPE', 'X'], dates: ['2026-12-18', '2026-12-20'] })).toEqual({ id: 'X', date: '2026-12-20', slots: ['2026-12-20T09:00:00+07:00'] });
  expect(tools['rank.pickBestWithSlot'].run({ ids: ['X'], dates: ['2026-12-25'] })).toBeNull();
});
