import { openDb } from '../db/db';
import { createSessionsRepo } from './sessions';

test('current() creates a session once per user; create() starts a new one', () => {
  const r = createSessionsRepo(openDb(':memory:'));
  const a = r.current('R1', 't1'); expect(r.current('R1', 't2').id).toBe(a.id);
  const b = r.create('R1', 't3'); expect(b.id).not.toBe(a.id); expect(r.current('R1', 't4').id).toBe(b.id);
  expect(r.current('R2', 't5').id).not.toBe(b.id);
});
test('last results, focus and pending question roundtrip; null clears', () => {
  const r = createSessionsRepo(openDb(':memory:'));
  const s = r.current('R1', 't');
  r.update(s.id, { last_results: ['L1', 'L2'], focus_listing_id: 'L2', pending_question: { id: 'q', options: [] } });
  expect(r.get(s.id)).toMatchObject({ last_results: ['L1', 'L2'], focus_listing_id: 'L2', pending_question: { id: 'q' } });
  r.update(s.id, { pending_question: null });
  expect(r.get(s.id)!.pending_question).toBeNull();
});
test('messages are appended in order with blocks; clearAll wipes sessions and messages', () => {
  const r = createSessionsRepo(openDb(':memory:'));
  const s = r.current('R1', 't');
  r.addMessage(s.id, 'user', 'xin chào', null, 't1'); r.addMessage(s.id, 'assistant', '', [{ type: 'text', text: 'chào' }], 't2');
  expect(r.messages(s.id).map((m) => [m.role, m.text, m.blocks])).toEqual([['user', 'xin chào', null], ['assistant', '', [{ type: 'text', text: 'chào' }]]]);
  expect(r.recentUserTexts(s.id, 3)).toEqual(['xin chào']);
  r.clearAll(); expect(r.messages(s.id)).toEqual([]);
});
test('resetResultsAll drops last results everywhere (import replace)', () => {
  const r = createSessionsRepo(openDb(':memory:'));
  const s = r.current('R1', 't'); r.update(s.id, { last_results: ['L1'], focus_listing_id: 'L1' });
  r.resetResultsAll(); expect(r.get(s.id)).toMatchObject({ last_results: [], focus_listing_id: null });
});
