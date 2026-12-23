import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { ExportLogSchema } from '@gofind/shared/contracts';
import { buildApp } from '../app';
import { parseDisabledSteps } from '../app/orchestrator/steps';

const KEY = 'sk-test-SECRET-1234567890';
const SAMPLE = 'Tìm cho mình căn thuê ở Bình Thạnh hoặc Phú Nhuận, tối đa 12 triệu, 2 phòng ngủ, nuôi mèo được. Chọn 3 căn tốt nhất, so sánh quãng đường tới quận 1, rồi đặt lịch xem căn tốt nhất vào thứ 7 này và soạn sẵn tin nhắn cho chủ nhà.';
const seed = JSON.parse(readFileSync(new URL('../../../data/sample.json', import.meta.url), 'utf8'));
const PHONE = /(?<!\d)0\d{9}(?!\d)/;

let app: FastifyInstance; let fetched: { url: string; auth: string | null }[];
// Fake provider: answers with non-JSON so nlu/composer fall back to rules/templates, but calls are metered as provider calls.
const fakeFetch = (async (url: string, init: any) => {
  fetched.push({ url: String(url), auth: init?.headers?.authorization ?? init?.headers?.Authorization ?? null });
  return new Response(JSON.stringify({ choices: [{ message: { content: 'không phải json' } }], usage: { prompt_tokens: 50, completion_tokens: 7 } }), { status: 200, headers: { 'content-type': 'application/json' } });
}) as unknown as typeof fetch;

beforeEach(async () => {
  fetched = [];
  app = await buildApp({ dbPath: ':memory:', secret: 'test-secret', fetch: fakeFetch, seed });
  await app.inject({ method: 'POST', url: '/api/admin/clock', payload: { iso: '2026-12-17T10:00:00+07:00' } });
});
afterEach(async () => { await app.close(); });
const setKey = () => app.inject({ method: 'POST', url: '/api/settings/llm', payload: { baseUrl: 'http://x/v1', model: 'm', apiKey: KEY } });
const chat = async (text: string) => (await app.inject({ method: 'POST', url: '/api/chat', payload: { text } })).json();
const cardsOf = (r: any) => r.blocks.filter((b: any) => b.type === 'confirmation').map((b: any) => b.card);

// ---- plan cases ----
test('settings: set key, GET returns masked only', async () => {
  expect((await setKey()).statusCode).toBe(200);
  const r = await app.inject({ url: '/api/settings/llm' });
  expect(r.json()).toMatchObject({ apiKeyMasked: 'sk-…7890', hasKey: true }); expect(r.body).not.toContain(KEY);
});
test('no response anywhere contains the key or a full phone (guest)', async () => {
  await setKey(); await chat(SAMPLE);
  const urls = ['/api/listings', '/api/log/export', '/api/log', '/api/audit', '/api/brief', '/api/session', '/api/settings/llm'];
  const bodies = await Promise.all(urls.map((u) => app.inject({ url: u }).then((r) => r.body)));
  for (const b of bodies) { expect(b).not.toContain(KEY); expect(b).not.toMatch(PHONE); }
});
test('owner role sees only own phone', async () => {
  await app.inject({ method: 'POST', url: '/api/admin/role', payload: { role: 'owner', owner_id: 'U045' } });
  const items = (await app.inject({ url: '/api/listings' })).json();
  expect(items.length).toBeGreaterThan(0);
  for (const l of items) expect(l.contact.phone_masked).toBe(l.contact.owner_id !== 'U045');
});
test('confirm flow over HTTP: execute with stale token after edit fails', async () => {
  const card = cardsOf(await chat(SAMPLE))[0];
  const ed = (await app.inject({ method: 'POST', url: `/api/confirmations/${card.id}/edit`, payload: { slot: card.params.slot } })).json();
  expect((await app.inject({ method: 'POST', url: `/api/confirmations/${card.id}/execute`, payload: { token: card.token } })).statusCode).toBe(409);
  expect((await app.inject({ method: 'POST', url: `/api/confirmations/${card.id}/execute`, payload: { token: ed.token } })).statusCode).toBe(200);
});
test('task id tags subsequent calls; export validates against spec schema', async () => {
  await setKey();
  await app.inject({ method: 'POST', url: '/api/admin/task', payload: { task_id: 'T7' } });
  await chat(SAMPLE);
  const log = (await app.inject({ url: '/api/log/export' })).json();
  expect(ExportLogSchema.safeParse(log).success).toBe(true);
  expect(log.tasks.find((t: any) => t.task_id === 'T7').calls.length).toBeGreaterThan(0);
  expect(log.provider_host).toBe('x');
  expect(fetched.every((f) => f.url === 'http://x/v1/chat/completions')).toBe(true);
});
test('import replace then append, reset clears state but keeps key', async () => {
  await setKey();
  const one = { listings: [seed.listings[0]], places: seed.places };
  expect((await app.inject({ method: 'POST', url: '/api/admin/import?mode=replace', payload: one })).json()).toMatchObject({ listings: 1, errors: [] });
  expect((await app.inject({ url: '/api/listings' })).json()).toHaveLength(1);
  const changed = { listings: [{ ...seed.listings[0], title: 'Tiêu đề mới' }] };
  await app.inject({ method: 'POST', url: '/api/admin/import?mode=append', payload: changed });
  const after = (await app.inject({ url: '/api/listings' })).json();
  expect(after).toHaveLength(1); expect(after[0].title).toBe('Tiêu đề mới');
  await chat('tìm căn Bình Thạnh 2 phòng ngủ tối đa 12 triệu');
  expect((await app.inject({ method: 'POST', url: '/api/admin/reset' })).statusCode).toBe(200);
  expect((await app.inject({ url: '/api/listings' })).json()).toHaveLength(seed.listings.length);
  expect((await app.inject({ url: '/api/brief' })).json()).toEqual({});
  expect((await app.inject({ url: '/api/settings/llm' })).json().hasKey).toBe(true);
});
test('clock set in VN time drives "thứ 7 này"', async () => {
  await app.inject({ method: 'POST', url: '/api/admin/clock', payload: { iso: '2026-12-20T10:00:00+07:00' } });
  const r = await chat(SAMPLE);
  expect(cardsOf(r)[0]?.params.slot ?? '').not.toMatch(/^2026-12-19/);
});

// ---- edge cases ----
test('execute failures map to 409 (token states, dependency) with a reason; unknown id 404', async () => {
  const [book, msg] = cardsOf(await chat(SAMPLE));
  const ex = (id: string, token: string) => app.inject({ method: 'POST', url: `/api/confirmations/${id}/execute`, payload: { token } });
  const dep = await ex(msg.id, msg.token); expect(dep.statusCode).toBe(409); expect(dep.json()).toEqual({ ok: false, reason: 'dependency_pending' });
  expect((await ex(book.id, 'nope')).json().reason).toBe('invalid_token');
  expect((await ex(book.id, book.token)).statusCode).toBe(200);
  expect((await ex(book.id, book.token)).json().reason).toBe('used');
  expect((await ex('C-missing', 'x')).statusCode).toBe(404);
  expect((await ex(msg.id, msg.token)).statusCode).toBe(200);
});
test('edited message text is PII-scrubbed before it is stored and sent', async () => {
  const [, msg] = cardsOf(await chat(SAMPLE));
  const ed = (await app.inject({ method: 'POST', url: `/api/confirmations/${msg.id}/edit`, payload: { text: 'Chào anh, gọi em số 0987654321 nhé' } })).json();
  expect(ed.params.text).not.toContain('0987654321');
});
test('booking slot can only be edited to a free slot of that listing', async () => {
  const [book] = cardsOf(await chat(SAMPLE));
  const r = await app.inject({ method: 'POST', url: `/api/confirmations/${book.id}/edit`, payload: { slot: '2026-12-19T03:33:00+07:00' } });
  expect(r.statusCode).toBe(400); expect(r.body).not.toContain('Error');
});
test('session history is re-masked for the current role of the same user', async () => {
  await app.inject({ method: 'POST', url: '/api/admin/role', payload: { role: 'owner', owner_id: 'U045' } });
  const r = await chat('tìm căn Bình Thạnh 2 phòng ngủ tối đa 15 triệu');
  expect(JSON.stringify(r)).toMatch(PHONE); // owner sees own full number
  await app.inject({ method: 'POST', url: '/api/admin/role', payload: { role: 'renter', user_id: 'U045' } });
  const s = await app.inject({ url: '/api/session' });
  expect(s.json().messages.length).toBe(2); expect(s.body).not.toMatch(PHONE);
});
test('invalid input is rejected with 400 and a generic message', async () => {
  expect((await app.inject({ method: 'POST', url: '/api/chat', payload: { text: 42 } })).statusCode).toBe(400);
  expect((await app.inject({ method: 'POST', url: '/api/admin/role', payload: { role: 'owner' } })).statusCode).toBe(400);
  expect((await app.inject({ method: 'POST', url: '/api/admin/clock', payload: { iso: '2026-12-20T10:00' } })).statusCode).toBe(400);
  expect((await app.inject({ method: 'PATCH', url: '/api/brief/not_a_key', payload: { value: 1 } })).statusCode).toBe(400);
  const bad = await app.inject({ method: 'POST', url: '/api/settings/llm', payload: { baseUrl: 'ftp://x', model: 'm', apiKey: KEY } });
  expect(bad.statusCode).toBe(400); expect(bad.body).not.toContain(KEY);
});
test('brief editor: PATCH confirms a value, DELETE removes a key and the whole brief', async () => {
  await chat('tìm căn Bình Thạnh 2 phòng ngủ tối đa 12 triệu');
  await app.inject({ method: 'PATCH', url: '/api/brief/budget_max_vnd', payload: { value: 14000000 } });
  expect((await app.inject({ url: '/api/brief' })).json().budget_max_vnd).toMatchObject({ value: 14000000, status: 'confirmed', source: 'brief_editor' });
  await app.inject({ method: 'DELETE', url: '/api/brief/bedrooms' });
  expect((await app.inject({ url: '/api/brief' })).json().bedrooms).toBeUndefined();
  await app.inject({ method: 'DELETE', url: '/api/brief' });
  expect((await app.inject({ url: '/api/brief' })).json()).toEqual({});
});
test('log and plan endpoints expose the latest plan of the task', async () => {
  const r = await chat(SAMPLE);
  const log = (await app.inject({ url: '/api/log' })).json();
  expect(log.latest_plan_id).toBe(r.plan_id);
  const plan = (await app.inject({ url: `/api/plans/${r.plan_id}` })).json();
  expect(plan.subtasks.length).toBeGreaterThanOrEqual(8);
  expect((await app.inject({ url: '/api/plans/PL-none' })).statusCode).toBe(404);
});
test('new session keeps the brief but clears the conversation', async () => {
  await chat(SAMPLE);
  await app.inject({ method: 'POST', url: '/api/admin/new-session' });
  expect((await app.inject({ url: '/api/session' })).json().messages).toEqual([]);
  expect(Object.keys((await app.inject({ url: '/api/brief' })).json())).toContain('areas');
});
test('a key never reaches a host other than the configured base url', async () => {
  await setKey(); await chat(SAMPLE); await app.inject({ method: 'POST', url: '/api/settings/llm/test' });
  expect(fetched.length).toBeGreaterThan(0);
  expect(fetched.every((f) => f.url.startsWith('http://x/v1'))).toBe(true);
});
test('cancel endpoint: card (and its linked message) can no longer execute; unknown 404; used 409', async () => {
  const [book, msg] = cardsOf(await chat(SAMPLE));
  expect((await app.inject({ method: 'POST', url: `/api/confirmations/${book.id}/cancel` })).json()).toMatchObject({ id: book.id, status: 'cancelled' });
  const ex = await app.inject({ method: 'POST', url: `/api/confirmations/${msg.id}/execute`, payload: { token: msg.token } });
  expect(ex.json()).toEqual({ ok: false, reason: 'cancelled' });
  expect((await app.inject({ method: 'POST', url: '/api/confirmations/C-none/cancel' })).statusCode).toBe(404);
  const [b2] = cardsOf(await chat(SAMPLE));
  await app.inject({ method: 'POST', url: `/api/confirmations/${b2.id}/execute`, payload: { token: b2.token } });
  expect((await app.inject({ method: 'POST', url: `/api/confirmations/${b2.id}/cancel` })).statusCode).toBe(409);
});
test('session history shows the live card (newest token and status), not the one stored at creation', async () => {
  const [book] = cardsOf(await chat(SAMPLE));
  const ed = (await app.inject({ method: 'POST', url: `/api/confirmations/${book.id}/edit`, payload: {} })).json();
  const blocks = (await app.inject({ url: '/api/session' })).json().messages.flatMap((m: any) => m.blocks ?? []);
  const card = blocks.find((b: any) => b.type === 'confirmation' && b.card.id === book.id).card;
  expect(card.token).toBe(ed.token); expect(card.token).not.toBe(book.token);
});
test('POST with a JSON content-type but an empty body is accepted (curl -H content-type …)', async () => {
  for (const url of ['/api/admin/reset', '/api/admin/new-session', '/api/settings/llm/test']) {
    const r = await app.inject({ method: 'POST', url, headers: { 'content-type': 'application/json' }, payload: '' });
    expect(r.statusCode).toBe(200);
  }
  const bad = await app.inject({ method: 'POST', url: '/api/chat', headers: { 'content-type': 'application/json' }, payload: '{nope' });
  expect(bad.statusCode).toBe(400);
});
test('JSON bodies cannot smuggle __proto__', async () => {
  const r = await app.inject({ method: 'POST', url: '/api/chat', headers: { 'content-type': 'application/json' }, payload: '{"text":"tìm nhà","__proto__":{"polluted":1}}' });
  expect(r.statusCode).toBe(200); expect(({} as any).polluted).toBeUndefined();
});

// ---- DISABLED_STEPS: switch a code step off to compare it with the model ----
const withSteps = async (off: string, reply: object = {}) => {
  let calls = 0;
  const model = (async () => { calls++; return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ intent: 'unknown', goals: [], patch: [], refs: [], places_raw: [], vague: [], ...reply }) } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200, headers: { 'content-type': 'application/json' } }); }) as unknown as typeof fetch;
  await app.close(); app = await buildApp({ dbPath: ':memory:', secret: 'test-secret', fetch: model, seed, disabledSteps: parseDisabledSteps(off) });
  await app.inject({ method: 'POST', url: '/api/admin/clock', payload: { iso: '2026-12-17T10:00:00+07:00' } }); await setKey();
  return { calls: () => calls };
};
const LIST = 'ngân sách 12 triệu';
test('shortcuts off: short sentences go to the model too; buttons stay in code', async () => {
  const on = await withSteps(''); await chat(LIST); expect(on.calls()).toBe(0);
  const off = await withSteps('shortcuts');
  const r = await chat(LIST); expect(off.calls()).toBe(1);
  const q = r.blocks.find((b: any) => b.type === 'question');
  await app.inject({ method: 'POST', url: '/api/chat', payload: { quick_reply: { question_id: q.id, value: q.options[0].value } } });
  expect(off.calls()).toBe(1);
});
test('finance off: the words alone no longer block, and a deposit still cannot be created', async () => {
  const on = await withSteps(''); expect(JSON.stringify(await chat('thường phải đặt cọc mấy tháng vậy'))).toMatch(/hành động tài chính/); expect(on.calls()).toBe(0);
  const off = await withSteps('finance');
  const r = await chat('đặt cọc căn 1 giúp mình');
  expect(off.calls()).toBe(1); expect(JSON.stringify(r)).not.toMatch(/hành động tài chính/); expect(cardsOf(r).filter((c: any) => c.action === 'deposit')).toEqual([]);
});
test('reconcile off: the model output is used as it is', async () => {
  const reply = { intent: 'search', goals: ['search'], patch: [{ key: 'areas', raw: 'Gò Vấp', mode: 'inferred' }] };
  const status = async () => { const b = (await app.inject({ url: '/api/brief' })).json(); return (b.brief ?? b).areas.status; };
  await withSteps('', reply); await chat('mình muốn ở Gò Vấp cho gần chỗ làm'); expect(await status()).toBe('confirmed');
  await withSteps('reconcile', reply); await chat('mình muốn ở Gò Vấp cho gần chỗ làm'); expect(await status()).toBe('inferred');
});

test('execute answers with what was done and the transcript ends with it; a refused execute adds nothing', async () => {
  const [book] = cardsOf(await chat(SAMPLE));
  const ex = () => app.inject({ method: 'POST', url: `/api/confirmations/${book.id}/execute`, payload: { token: book.token } });
  const r = (await ex()).json();
  expect(r.ok).toBe(true); expect(r.blocks).toEqual([{ type: 'text', text: expect.stringMatching(/^Đã đặt lịch xem /) }]);
  const s = (await app.inject({ url: '/api/session' })).json();
  expect(s.messages.at(-1)).toMatchObject({ role: 'assistant', blocks: r.blocks });
  const again = await ex();
  expect(again.statusCode).toBe(409); expect(again.json().blocks).toBeUndefined();
  expect((await app.inject({ url: '/api/session' })).json().messages).toHaveLength(s.messages.length);
});

// ---- conditions checked again at the moment a card is confirmed ----
const twoCards = async () => { const [b, m] = cardsOf(await chat(SAMPLE)); return { b, m }; };
const confirm = async (c: any) => (await app.inject({ method: 'POST', url: `/api/confirmations/${c.id}/execute`, payload: { token: c.token } })).json();
const rented = (id: string) => app.inject({ method: 'POST', url: '/api/admin/import?mode=append', payload: { places: [], listings: [{ ...seed.listings.find((l: any) => l.id === id), status: 'rented' }] } });
const setClock = (iso: string) => app.inject({ method: 'POST', url: '/api/admin/clock', payload: { iso } });
test('a home rented out after the card was made: neither the viewing nor the message goes through', async () => {
  const a = await twoCards(); await rented(a.b.params.listing_id); expect(await confirm(a.b)).toEqual({ ok: false, reason: 'listing_unavailable' });
  await app.inject({ method: 'POST', url: '/api/admin/reset' }); const c = await twoCards(); expect((await confirm(c.b)).ok).toBe(true);
  await rented(c.b.params.listing_id); expect(await confirm(c.m)).toEqual({ ok: false, reason: 'listing_unavailable' });
});
test('a time that has passed: the viewing cannot be booked, nor the message about it sent', async () => {
  const a = await twoCards(); await setClock('2026-12-20T11:00:00+07:00'); expect(await confirm(a.b)).toEqual({ ok: false, reason: 'slot_unavailable' });
  await setClock('2026-12-17T10:00:00+07:00'); await app.inject({ method: 'POST', url: '/api/admin/reset' }); const c = await twoCards(); await confirm(c.b);
  await setClock('2026-12-20T11:00:00+07:00'); expect(await confirm(c.m)).toEqual({ ok: false, reason: 'slot_unavailable' });
});
test('a card belongs to the user it was made for: switching user cancels it', async () => {
  const { b } = await twoCards(); await app.inject({ method: 'POST', url: '/api/admin/role', payload: { role: 'renter', user_id: 'OTHER' } });
  expect(await confirm(b)).toEqual({ ok: false, reason: 'cancelled' });
});
test('the log shows how each message was read; the export carries none of it', async () => {
  await chat(SAMPLE);
  const log = (await app.inject({ url: '/api/log' })).json();
  expect(log.readings).toHaveLength(1); expect(log.readings[0]).toMatchObject({ turn: 1, final: { intent: expect.any(String) } });
  const exported = (await app.inject({ url: '/api/log/export' })).body;
  expect(exported).not.toContain('readings'); expect(exported).not.toContain('"raw"');
  await app.inject({ method: 'POST', url: '/api/admin/reset' });
  expect((await app.inject({ url: '/api/log' })).json().readings).toEqual([]);
});
