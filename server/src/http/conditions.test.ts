/** Every action in every state a user can reach, over HTTP: what it depends on is checked, whatever the model says. */
import { readFileSync } from 'node:fs';
import { buildApp } from '../app';

const seed = JSON.parse(readFileSync(new URL('../../../data/sample.json', import.meta.url), 'utf8'));
const EMPTY = { goals: [], patch: [], refs: [], places_raw: [], vague: [] };
type Stage = 'list' | 'focus' | 'card' | 'booked' | 'sent';
const LIST = 'tìm căn 2 phòng ngủ ở Phú Nhuận tối đa 12 triệu nuôi mèo'; // L002 (19/12 10h 16h, 22/12 19h), L006

async function at(stage: Stage) {
  let real = Date.parse('2026-12-23T10:00:00Z'); let answer: any = {};
  const fetch = (async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ ...EMPTY, ...answer }) } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }),
    { status: 200, headers: { 'content-type': 'application/json' } })) as any;
  const app = await buildApp({ dbPath: ':memory:', secret: 's', seed, fetch, realNow: () => real });
  const post = async (url: string, payload: any = {}) => (await app.inject({ method: 'POST', url, payload })).json();
  const clock = (iso: string) => post('/api/admin/clock', { iso }); await clock('2026-12-17T10:00:00+07:00');
  const tap = (q: any, value: string) => post('/api/chat', { quick_reply: { question_id: q.id, value } });
  const confirm = (c: any) => post(`/api/confirmations/${c.id}/execute`, { token: c.token });
  await post('/api/chat', { text: LIST });
  const q = stage === 'list' ? undefined : question(await post('/api/chat', { text: 'căn thứ 1' }));
  const [book, message] = ['card', 'booked', 'sent'].includes(stage) ? cards(await tap(q, q.options[0].value)) : [];
  if (stage === 'booked' || stage === 'sent') await confirm(book);
  if (stage === 'sent') await confirm(message);
  return {
    q, book, message, post, clock, tap, confirm, later: (min: number) => { real += min * 60e3; },
    edit: (c: any, patch: any) => post(`/api/confirmations/${c.id}/edit`, patch),
    rent: (id: string) => post('/api/admin/import?mode=append', { places: [], listings: [{ ...seed.listings.find((l: any) => l.id === id), status: 'rented' }] }),
    /** the model answers `nlu` to this message */
    async says(nlu: any, text = 'làm giúp mình với nha') { answer = nlu; await post('/api/settings/llm', { baseUrl: 'http://x/v1', model: 'm', apiKey: 'k-12345678' }); return post('/api/chat', { text }); },
  };
}
const question = (r: any) => r.blocks.find((b: any) => b.type === 'question');
const cards = (r: any) => r.blocks.filter((b: any) => b.type === 'confirmation').map((b: any) => b.card);
const kinds = (r: any) => cards(r).map((c: any) => `${c.action}:${c.params.listing_id}`);
const compared = (r: any) => r.blocks.find((b: any) => b.type === 'comparison')?.table.map((x: any) => x.id);
const said = (r: any) => r.blocks.filter((b: any) => b.type === 'text' || b.type === 'notice').map((b: any) => b.text).join(' ');

// ---- cards that ran out of time
test('an expired card is never said to wait, and one shown again can be confirmed', async () => {
  const s = await at('card'); s.later(11);
  const status = said(await s.says({ intent: 'ask_status' })); expect(status).toMatch(/hết hạn/); expect(status).not.toMatch(/còn chờ/);
  const shown = cards(await s.says({ intent: 'draft_message' })); expect(shown.map((c: any) => c.action)).toEqual(['book_viewing', 'send_message']);
  for (const c of shown) expect((await s.confirm(c)).ok).toBe(true);
});
test('the message of a booked viewing that ran out of time is offered again, and can be sent', async () => {
  const s = await at('booked'); s.later(11); const [c] = cards(await s.says({ intent: 'draft_message' }));
  expect(c.params.slot).toBe(s.book.params.slot); expect((await s.confirm(c)).ok).toBe(true);
});
test('a waiting booking whose hour has passed is not shown again: the message goes without it', async () => {
  const s = await at('card'); await s.clock('2026-12-19T11:00:00+07:00'); const r = await s.says({ intent: 'draft_message' });
  expect(cards(r).filter((c: any) => c.params.slot === s.book.params.slot)).toEqual([]);
});
test('"xong chưa" names the booking before its message', async () => {
  for (let i = 0; i < 4; i++) { const t = said(await (await at('card')).says({ intent: 'ask_status' })); expect(t.indexOf('Lịch xem')).toBeLessThan(t.indexOf('Tin nhắn')); }
});
// ---- old buttons
test('an hour button pressed after the home was rented out says that', async () => {
  const s = await at('focus'); await s.rent('L002'); const r = await s.tap(s.q, s.q.options[0].value); expect(said(r)).toMatch(/L002 không còn cho thuê/); expect(cards(r)).toEqual([]);
});
test('a button value that was never offered does nothing', async () => {
  const other = seed.listings.find((l: any) => l.id === 'L001');
  const s = await at('focus'); expect(cards(await s.tap(s.q, `book|L001|${other.viewing_slots[0]}`))).toEqual([]);
});
// ---- several things in one message
test.each(['list', 'focus', 'card', 'booked', 'sent'] as Stage[])('compare and write to the owner, at stage %s: the comparison is given, the message follows its own conditions', async (stage) => {
  const r = await (await at(stage)).says({ intent: 'compare', goals: ['compare', 'draft_message:ref'] });
  expect(said(r)).not.toMatch(/Chưa có căn nào/); expect(compared(r)).toEqual(['L002', 'L006']);
  expect(kinds(r)).toEqual(stage === 'list' ? [] : stage === 'card' ? ['book_viewing:L002', 'send_message:L002'] : ['send_message:L002']);
  if (stage === 'list') expect(question(r).id).toMatch(/^unclear_reference/);
  if (stage === 'booked') expect(cards(r)[0].params.slot).toBe('2026-12-19T10:00:00+07:00');
});
test('compare and write, nothing in focus: the answer to "which one" continues with the message', async () => {
  const s = await at('list'); const q = question(await s.says({ intent: 'compare', goals: ['compare', 'draft_message:ref'] })); expect(kinds(await s.tap(q, 'L006'))).toEqual(['send_message:L006']);
});
test('compare and write about a home just rented out: no message to its owner', async () => {
  const s = await at('focus'); await s.rent('L002'); const r = await s.says({ intent: 'compare', goals: ['compare', 'draft_message:ref'] }); expect(cards(r)).toEqual([]); expect(said(r)).toMatch(/L002 không còn cho thuê/);
});
test('book and write when it is already booked: the message still waiting is shown; one that was sent is not written twice', async () => {
  const nlu = { intent: 'book', goals: ['book:ref', 'draft_message:ref'] };
  const a = await (await at('booked')).says(nlu); expect(said(a)).toMatch(/đã có lịch xem/); expect(kinds(a)).toEqual(['send_message:L002']);
  const b = await (await at('sent')).says(nlu); expect(said(b)).toMatch(/đã có lịch xem/); expect(kinds(b)).toEqual([]);
});
test('one listing alone is not a comparison', async () => { expect(compared(await (await at('card')).says({ intent: 'book', goals: ['book:ref', 'draft_message:ref'] }))).toBeUndefined(); });
// ---- a home on screen that is no longer for rent
test('a rented home leaves the comparison and the distances, and its answer says so', async () => {
  const s = await at('focus'); await s.rent('L002');
  const c = await s.says({ intent: 'compare', goals: ['compare'] }); expect(compared(c)).toBeUndefined(); expect(said(c)).toMatch(/L002 không còn cho thuê/);
  const d = await s.says({ intent: 'compare', goals: ['distance:landmark'], places_raw: ['sân bay'] }, 'tới sân bay xa không'); expect(said(d)).toMatch(/L006 ≈/); expect(said(d)).not.toMatch(/L002 ≈/);
  expect(said(await (async () => { const x = await at('focus'); await x.rent('L002'); return x.says({ intent: 'ask_listing_info' }, 'có máy giặt không vậy'); })())).toMatch(/L002 không còn cho thuê/);
});
test('"xong chưa" warns about a viewing of a home that was rented out', async () => { const s = await at('booked'); await s.rent('L002'); expect(said(await s.says({ intent: 'ask_status' }))).toMatch(/L002 không còn cho thuê/); });
// ---- after the viewing
test('after the viewing: "chốt căn này" says it is over and what this app does not do; "xong chưa" says it too', async () => {
  const s = await at('sent'); await s.clock('2026-12-19T12:00:00+07:00');
  expect(said(await s.says({ intent: 'ask_status' }))).toMatch(/L002 lúc T7 19\/12 10:00 đã qua/);
  const r = await s.says({ intent: 'select' }); expect(said(r)).toMatch(/đã qua/); expect(said(r)).not.toMatch(/không có lịch trống/); expect(cards(r)).toEqual([]);
  expect(question(r).options.map((o: any) => o.value)).toEqual(['2026-12-19T16:00:00+07:00', '2026-12-22T19:00:00+07:00']);
});
test.each(['15/12', '15/12/2026'])('a viewing day that has passed (%s) is not used: the free hours are asked', async (raw) => {
  const r = await (await at('focus')).says({ intent: 'book', patch: [{ key: 'viewing_date', raw, mode: 'explicit' }] }, `xem ${raw} nha`);
  expect(said(r)).toMatch(/chưa xác định được/); expect(question(r).options).toHaveLength(3);
});
// ---- editing a card
test('a message cannot be emptied; a card of a rented home cannot be moved', async () => {
  const s = await at('booked'); expect(await s.edit(s.message, { text: '   ' })).toEqual({ error: 'text_empty' });
  const c = await at('card'); await c.rent('L002'); expect(await c.edit(c.book, { slot: '2026-12-22T19:00:00+07:00' })).toEqual({ error: 'listing_unavailable' });
});
test('a viewing confirmed at an hour that collides with another one is pointed out', async () => {
  const s = await at('booked'); await s.post('/api/chat', { text: 'tìm căn 2 phòng ngủ ở Bình Thạnh tối đa 12 triệu nuôi mèo' });
  const [c] = cards(await s.post('/api/chat', { text: 'đặt lịch căn L013 10h thứ 7 này' })); expect(said(await s.confirm(c))).toMatch(/trùng hoặc sát lịch xem căn L002/);
});
// ---- a day that cannot be used, or that changes nothing
test('a day that cannot be used never falls back on the day saved before', async () => {
  for (const raw of ['15/12', '31/2']) {
    const r = await (await at('card')).says({ intent: 'book', refs: [{ raw: 'căn 1', index: 0 }], patch: [{ key: 'viewing_date', raw, mode: 'explicit' }] }, `căn 1 xem ngày ${raw} được không`);
    expect(said(r)).toMatch(/chưa xác định được/); expect(cards(r)).toEqual([]);
    expect(question(r).options.map((o: any) => o.value)).toEqual(['2026-12-19T10:00:00+07:00', '2026-12-19T16:00:00+07:00', '2026-12-22T19:00:00+07:00']);
  }
});
test('saying the hour the waiting card already has is not a change', async () => {
  const s = await at('focus'); await s.says({ intent: 'book', patch: [{ key: 'viewing_date', raw: 'thứ 7', mode: 'explicit' }] }, 'xem thứ 7 nha');
  const r = await s.says({ intent: 'book', patch: [{ key: 'viewing_time', raw: '10h', mode: 'explicit' }] }, 'vậy 10h đi');
  expect(said(r)).not.toMatch(/huỷ thẻ/); expect(cards(r)[0].params.slot).toBe('2026-12-19T10:00:00+07:00');
  expect(said(await s.says({ intent: 'book', patch: [{ key: 'viewing_time', raw: '16h', mode: 'explicit' }] }, 'thôi 16h đi'))).toMatch(/huỷ thẻ/);
});
