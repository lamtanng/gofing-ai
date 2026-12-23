import { renderBlocks } from './render';
import { COPY } from './copy';

const card = (id: string) => ({ id, action: 'book_viewing', params: {}, token: 't', editable: [], expires_at: 'x', status: 'pending' }) as any;
test('block order: text, assumptions, listings, comparison, notices, cards, plan, question last', () => {
  const b = renderBlocks({
    text: 'xin chào', assumptions: [{ key: 'viewing_date', text: 'Ngày xem: Thứ 7, 19/12/2026' }], listings: [{ id: 'L1' } as any],
    comparison: { text: 'L1 tốt', table: [{ id: 'L1', price_vnd: 1 }] }, notices: [{ level: 'warn', text: 'chú ý' }],
    cards: [card('C1'), card('C2')], plan_id: 'PL-1', question: { id: 'q', kind: 'k', text: 'Hỏi?', options: [] },
  });
  expect(b.map((x) => x.type)).toEqual(['text', 'assumptions', 'listings', 'comparison', 'notice', 'confirmation', 'confirmation', 'plan', 'question']);
});
test('empty parts are omitted; never more than one question', () => {
  expect(renderBlocks({ assumptions: [], notices: [], cards: [] })).toEqual([]);
  const b = renderBlocks({ assumptions: [], notices: [], cards: [], question: { id: 'q', kind: 'k', text: 'A?', options: [] } });
  expect(b.filter((x) => x.type === 'question')).toHaveLength(1);
});
test('fixed turn copy never asks a question and never claims in-budget', () => {
  const turnKeys = Object.keys(COPY).filter((k) => /^(result_|select_|new_|booking_|slot_)/.test(k));
  expect(turnKeys.length).toBeGreaterThanOrEqual(8);
  for (const k of turnKeys) { expect((COPY as any)[k]).not.toContain('?'); expect((COPY as any)[k]).not.toMatch(/trong ngân sách/); }
});
