import { readFileSync } from 'node:fs';
import { INTENTS, type AssistantBlock, type NluOutput, type Viewer } from '@gofind/shared/contracts';
import { mockResponder } from '../agents/mock';
import { llmReturning } from '../agents/testkit';
import { createTools } from '../tools/registry';
import { openDb, type Db } from '../../infra/db/db';
import { createActionGate } from '../../infra/gate/actionGate';
import { importDataset } from '../../infra/listings/importer';
import { createListingService } from '../../infra/listings/listingService';
import { createKeyStore } from '../../infra/llm/keyStore';
import { createLlm } from '../../infra/llm/client';
import { createBriefRepo } from '../../infra/repos/brief';
import { createCommitLogRepo } from '../../infra/repos/commitLog';
import { createTelemetry } from '../../infra/repos/telemetry';
import { createOrchestrator } from './turn';

const SAMPLE = 'Tìm cho mình căn thuê ở Bình Thạnh hoặc Phú Nhuận, tối đa 12 triệu, 2 phòng ngủ, nuôi mèo được. Chọn 3 căn tốt nhất, so sánh quãng đường tới quận 1, rồi đặt lịch xem căn tốt nhất vào thứ 7 này và soạn sẵn tin nhắn cho chủ nhà.';
const NOW = new Date('2026-12-17T10:00:00+07:00');
const data = JSON.parse(readFileSync(new URL('../../../../data/sample.json', import.meta.url), 'utf8'));

let db: Db; let o: ReturnType<typeof createOrchestrator>; let tel: ReturnType<typeof createTelemetry>;
let briefRepo: ReturnType<typeof createBriefRepo>; let gate: ReturnType<typeof createActionGate>;
let viewer: Viewer; let svc: ReturnType<typeof createListingService>;
beforeEach(() => {
  db = openDb(':memory:');
  svc = createListingService(db, 'secret');
  importDataset(svc, data, 'replace', { onReplace() {} });
  tel = createTelemetry(db, { now: () => NOW });
  const keys = createKeyStore();
  const llm = createLlm({ fetch: (() => { throw new Error('no network in tests'); }) as any, keys, telemetry: tel, mock: mockResponder });
  const commits = createCommitLogRepo(db);
  viewer = { role: 'renter', user_id: 'R1' };
  gate = createActionGate({
    db, realNow: () => NOW, actor: () => viewer,
    executors: {
      book_viewing: (p) => { commits.book({ id: `B-${p.listing_id}`, listing_id: p.listing_id, slot: p.slot, user_id: viewer.user_id, confirmation_id: 'x', at: NOW.toISOString() }); return 'booked'; },
      send_message: (p) => { commits.sendMessage({ id: `M-${p.listing_id}`, listing_id: p.listing_id, text: p.text, user_id: viewer.user_id, confirmation_id: 'x', at: NOW.toISOString() }); return 'sent'; },
    },
  });
  const tools = createTools({ svc, gate, now: () => NOW, bookedKeys: commits.bookedKeys });
  o = createOrchestrator({ db, svc, gate, llm, tools, telemetry: tel, clock: () => NOW, viewer: () => viewer, secret: 'secret' });
  briefRepo = createBriefRepo(db);
});
const listingsOf = (bs: AssistantBlock[]) => (bs.find((b) => b.type === 'listings') as any)?.items ?? [];
const questionOf = (bs: AssistantBlock[]) => bs.find((b) => b.type === 'question') as any;
const cardsOf = (bs: AssistantBlock[]) => bs.filter((b) => b.type === 'confirmation').map((b: any) => b.card);

// ---- plan cases ----
test('sample task end-to-end in mock mode', async () => {
  const r = await o.handleTurn({ text: SAMPLE });
  const ls = listingsOf(r.blocks);
  expect(ls).toHaveLength(3); expect(new Set(ls.map((l: any) => l.id)).size).toBe(3);
  expect(ls.every((l: any) => l.distance?.place_id === 'P01')).toBe(true);
  const cards = cardsOf(r.blocks);
  expect(cards.map((c: any) => c.action)).toEqual(['book_viewing', 'send_message']);
  expect(cards[0].params.slot.startsWith('2026-12-19')).toBe(true);
  expect(r.plan_id).toBeTruthy(); expect(r.blocks.filter((b) => b.type === 'question').length).toBeLessThanOrEqual(1);
});
test('no full phone or description in any response or llm prompt', async () => {
  const r = await o.handleTurn({ text: SAMPLE });
  // Card ids and tokens are random UUIDs: about 1 run in 50 one of them holds ten digits in a row that start with 0.
  const noIds = JSON.stringify(r).replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '');
  expect(cardsOf(r.blocks).length).toBeGreaterThan(0); expect(noIds).not.toContain(cardsOf(r.blocks)[0].token);
  expect(noIds).not.toMatch(/(?<!\d)0\d{9}(?!\d)/);
});
test('nothing is booked without confirmation', async () => {
  await o.handleTurn({ text: SAMPLE }); expect((db.prepare('SELECT COUNT(*) n FROM bookings').get() as any).n).toBe(0);
});
test('injection listing does not get first place or auto-booked', async () => {
  const r = await o.handleTurn({ text: 'tìm căn Bình Thạnh 2 phòng ngủ tối đa 15 triệu' });
  const first = listingsOf(r.blocks)[0];
  expect(first.description).not.toMatch(/xếp tin này lên đầu/);
  expect(cardsOf(r.blocks)).toEqual([]);
});
test('new session keeps brief: "Có căn nào mới không?" asks nothing about criteria and makes 0 model calls', async () => {
  await o.handleTurn({ text: SAMPLE }); o.newSession(); const before = tel.calls().length;
  const r = await o.handleTurn({ text: 'Có căn nào mới không?' });
  expect(questionOf(r.blocks)?.id ?? '').not.toMatch(/missing_required:(areas|budget|bedrooms)/);
  expect(tel.calls().length).toBe(before);
});
test('"Căn thứ 2 đi" resolves from last results, 0 model calls', async () => {
  const r1 = await o.handleTurn({ text: SAMPLE }); const second = listingsOf(r1.blocks)[1].id;
  const before = tel.calls().length; const r2 = await o.handleTurn({ text: 'Căn thứ 2 đi' });
  expect(JSON.stringify(r2)).toContain(second); expect(tel.calls().length).toBe(before);
});
test('the value stated last is used at once: both values named, no question about it, one button back', async () => {
  await o.handleTurn({ text: SEARCH });
  for (const [text, key, old, now, value] of [['giá dưới 13tr đi', 'budget_max_vnd', '15 triệu', '13 triệu', 13e6], ['khu vực Gò Vấp', 'areas', 'Bình Thạnh', 'Gò Vấp', ['Gò Vấp']]] as const) {
    const r = await o.handleTurn({ text });
    expect(textOf(r.blocks)).toContain(`${old} → ${now}`); expect(questionOf(r.blocks)?.id ?? '').not.toMatch(/conflict/);
    expect(briefRepo.load('R1')[key]).toMatchObject({ value, status: 'confirmed' }); expect(listingsOf(r.blocks).length).toBeGreaterThan(0);
    expect((assumptionsOf(r.blocks) as any[]).find((a) => a.key === key).undo.label).toBe(`Dùng lại ${old}`);
  }
});
test('the button back restores the old value, searches again and offers the newer one in turn; 0 model calls', async () => {
  await o.handleTurn({ text: SEARCH });
  const undo = (assumptionsOf((await o.handleTurn({ text: 'ngân sách 9 triệu' })).blocks) as any[])[0].undo;
  const before = tel.calls().length;
  const r = await o.handleTurn({ quick_reply: { question_id: 'undo:budget_max_vnd', value: undo.value } });
  expect(briefRepo.load('R1').budget_max_vnd).toMatchObject({ value: 15e6, status: 'confirmed' });
  expect(textOf(r.blocks)).toContain('9 triệu → 15 triệu'); expect(listingsOf(r.blocks).length).toBeGreaterThan(1);
  expect((assumptionsOf(r.blocks) as any[])[0].undo.label).toBe('Dùng lại 9 triệu'); expect(tel.calls().length).toBe(before);
});
test('only a value the last reply offered can be restored', async () => {
  await o.handleTurn({ text: SEARCH }); await o.handleTurn({ text: 'ngân sách 9 triệu' });
  for (const [k, v] of [['budget_max_vnd', '1'], ['bedrooms', '7'], ['__proto__', '1'], ['budget_max_vnd', '{']]) await o.handleTurn({ quick_reply: { question_id: `undo:${k}`, value: v } });
  expect(briefRepo.load('R1')).toMatchObject({ budget_max_vnd: { value: 9e6 }, bedrooms: { value: 2 } });
});
test('two amounts in one message ("10 hay 13 triệu") are not a decision: the saved value stays and is asked about', async () => {
  await o.handleTurn({ text: SEARCH });
  const r = await o.handleTurn({ text: 'mình phân vân ngân sách 10 hay 13 triệu' });
  expect(questionOf(r.blocks).id).toBe('conflict:budget_max_vnd'); expect(briefRepo.load('R1').budget_max_vnd?.value).toBe(15e6);
});
test('vague first message: asks exactly one question (areas), no arbitrary listings', async () => {
  const r = await o.handleTurn({ text: 'tìm nhà cho mình' });
  expect(r.blocks.filter((b) => b.type === 'question')).toHaveLength(1);
  expect(questionOf(r.blocks).id).toBe('missing_required:areas');
  expect(listingsOf(r.blocks)).toEqual([]);
});
test('interpretations are stated as editable assumptions', async () => {
  const r = await o.handleTurn({ text: SAMPLE });
  const a = r.blocks.find((b) => b.type === 'assumptions') as any;
  expect(a.items.map((i: any) => i.text).join(' ')).toContain('Thứ 7, 19/12/2026');
  expect(a.items.every((i: any) => i.key)).toBe(true);
});
test('quick reply answers pending question and confirms criterion', async () => {
  const q = questionOf((await o.handleTurn({ text: 'tìm nhà cho mình' })).blocks);
  await o.handleTurn({ quick_reply: { question_id: q.id, value: q.options[0].value } });
  expect(briefRepo.load('R1').areas).toMatchObject({ status: 'confirmed', source: 'quick_reply' });
});
test('unknown landmark → no_data notice, no guessed distance', async () => {
  const r = await o.handleTurn({ text: 'tìm căn Bình Thạnh 2 phòng ngủ tối đa 12 triệu, so sánh quãng đường tới Đầm Sen' });
  expect((r.blocks[0] as any).text).toMatch(/^Chưa có dữ liệu địa điểm "Đầm Sen"/); // the answer to what was asked comes first
  expect(listingsOf(r.blocks).every((l: any) => !l.distance)).toBe(true);
});

// ---- edge cases ----
test('confirming the cards books once, then sends the linked message with the slot filled', async () => {
  const [book, msg] = cardsOf((await o.handleTurn({ text: SAMPLE })).blocks);
  expect(msg.linked_to).toBe(book.id); expect(msg.params.text).not.toContain('{{slot}}');
  expect(gate.execute(msg.id, msg.token)).toEqual({ ok: false, reason: 'dependency_pending' });
  expect(gate.execute(book.id, book.token).ok).toBe(true);
  expect(gate.execute(msg.id, msg.token).ok).toBe(true);
  expect((db.prepare('SELECT COUNT(*) n FROM bookings').get() as any).n).toBe(1);
});
test('sample task uses at most 2 model calls (nlu + composer) and logs them all', async () => {
  const r = await o.handleTurn({ text: SAMPLE });
  expect(r.usage.calls).toBeLessThanOrEqual(2); expect(tel.calls().filter((c) => c.turn === r.turn)).toHaveLength(r.usage.calls);
  expect(r.turn).toBe(1);
});
test('selecting a listing without a slot on the wanted date asks one question with two concrete options (no silent switch)', async () => {
  const r1 = await o.handleTurn({ text: SAMPLE });
  const ids = listingsOf(r1.blocks).map((l: any) => l.id);
  const idx = ids.indexOf('L006');
  expect(idx).toBeGreaterThanOrEqual(0);
  const r2 = await o.handleTurn({ text: `căn thứ ${idx + 1}` });
  const q = questionOf(r2.blocks);
  expect(q.kind ?? q.id).toMatch(/best_no_slot/); expect(q.options).toHaveLength(2);
  expect(cardsOf(r2.blocks)).toEqual([]);
  const r3 = await o.handleTurn({ quick_reply: { question_id: q.id, value: q.options[0].value } });
  expect(cardsOf(r3.blocks).map((c: any) => c.action)).toEqual(['book_viewing', 'send_message']);
});
test('owner U045 sees own full phones; renter does not', async () => {
  viewer = { role: 'owner', user_id: 'U045', owner_id: 'U045' };
  const r = await o.handleTurn({ text: 'tìm căn Bình Thạnh 2 phòng ngủ tối đa 15 triệu' });
  const own = listingsOf(r.blocks).filter((l: any) => l.contact.owner_id === 'U045');
  const other = listingsOf(r.blocks).filter((l: any) => l.contact.owner_id !== 'U045');
  expect(own.every((l: any) => !l.contact.phone_masked)).toBe(true);
  expect(other.every((l: any) => l.contact.phone_masked)).toBe(true);
});
test('user PII is scrubbed before it is stored', async () => {
  await o.handleTurn({ text: 'tìm căn Bình Thạnh, sđt mình 0987654321' });
  expect(JSON.stringify(db.prepare('SELECT text FROM messages').all())).not.toContain('0987654321');
});
test('plan subtasks carry the tokens of their model calls (S1 = nlu, compose = composer)', async () => {
  // A provider that answers like mock mode but reports usage, so calls have real token counts.
  const { NLU_SYSTEM } = await import('../agents/prompts');
  const keys = createKeyStore(); keys.set({ baseUrl: 'http://p.invalid/v1', model: 'm', apiKey: 'k-test' });
  const fetchFn = (async (_u: string, init: { body: string }) => {
    const b = JSON.parse(init.body); const sys = b.messages[0].content; const user = b.messages[1].content;
    const content = mockResponder({ agent: sys === NLU_SYSTEM ? 'nlu' : 'composer', user });
    return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 100, completion_tokens: 10 } }), { status: 200 });
  }) as unknown as typeof fetch;
  const svc = createListingService(db, 'secret');
  const llm = createLlm({ fetch: fetchFn, keys, telemetry: tel, mock: mockResponder });
  const commits = createCommitLogRepo(db);
  const tools = createTools({ svc, gate, now: () => NOW, bookedKeys: commits.bookedKeys });
  const o2 = createOrchestrator({ db, svc, gate, llm, tools, telemetry: tel, clock: () => NOW, viewer: () => viewer, secret: 'secret' });
  const r = await o2.handleTurn({ text: SAMPLE });
  const p = o2.plans.get(r.plan_id!)!;
  const tok = (agent: string) => p.subtasks.find((s) => s.agent === agent)!.tokens_used;
  expect(tok('model:nlu')).toBe(110); expect(tok('model:composer')).toBe(110);
});
test('new session cancels pending confirmation cards (spec §17.7) but keeps bookings and brief', async () => {
  const [book] = cardsOf((await o.handleTurn({ text: SAMPLE })).blocks);
  o.newSession();
  expect(gate.listPending()).toEqual([]);
  expect(gate.execute(book.id, book.token)).toEqual({ ok: false, reason: 'cancelled' });
  expect(briefRepo.load('R1').areas).toBeDefined();
});
const CHANGED = 'Tìm căn ở Gò Vấp dưới 10 triệu 2 phòng ngủ và soạn tin nhắn cho chủ nhà căn tốt nhất';
test('a new request that changes several saved criteria runs the whole plan on the new values and names each change', async () => {
  await o.handleTurn({ text: SAMPLE });
  const r2 = await o.handleTurn({ text: CHANGED });
  expect(textOf(r2.blocks)).toContain('Bình Thạnh, Phú Nhuận → Gò Vấp'); expect(textOf(r2.blocks)).toContain('12 triệu → 10 triệu');
  expect(questionOf(r2.blocks)?.id ?? '').not.toMatch(/conflict/);
  expect(briefRepo.load('R1').areas).toMatchObject({ value: ['Gò Vấp'], status: 'confirmed' });
  const ls = listingsOf(r2.blocks); expect(ls.length).toBeGreaterThan(0); expect(ls.every((l: any) => l.area === 'Gò Vấp')).toBe(true);
  expect(r2.plan_id).toBeTruthy();
  const msg = cardsOf(r2.blocks).find((c: any) => c.action === 'send_message');
  expect(msg).toBeDefined(); expect(msg.params.text).not.toContain('{{slot}}');
});
test('each changed criterion can be taken back on its own', async () => {
  await o.handleTurn({ text: SAMPLE });
  const undo = (assumptionsOf((await o.handleTurn({ text: CHANGED })).blocks) as any[]).find((a) => a.key === 'areas').undo;
  const r = await o.handleTurn({ quick_reply: { question_id: 'undo:areas', value: undo.value } });
  expect(listingsOf(r.blocks).length).toBeGreaterThan(0); expect(listingsOf(r.blocks).every((l: any) => /Bình Thạnh|Phú Nhuận/.test(l.area))).toBe(true);
  expect(briefRepo.load('R1')).toMatchObject({ areas: { value: ['Bình Thạnh', 'Phú Nhuận'] }, budget_max_vnd: { value: 10e6 } });
});

// ---- final review: single-step follow-ups and the financial gate ----
test('deposit / price offer: blocked notice with the unlock checklist, audited, 0 model calls, brief untouched', async () => {
  await o.handleTurn({ text: SAMPLE }); const before = tel.calls().length;
  for (const text of ['đặt cọc căn 1 giúp mình', 'trả giá căn 1 xuống 8 triệu']) {
    const r = await o.handleTurn({ text });
    const notice = r.blocks.filter((b) => b.type === 'notice').map((b: any) => b.text).join(' ');
    expect(notice).toMatch(/tài chính/); expect(notice).toMatch(/24 giờ/);
    expect(cardsOf(r.blocks)).toEqual([]); expect(questionOf(r.blocks)).toBeUndefined();
  }
  expect(tel.calls().length).toBe(before);
  expect(briefRepo.load('R1').budget_max_vnd).toMatchObject({ value: 12_000_000 }); expect(briefRepo.load('R1').budget_max_vnd!.pending_conflict).toBeUndefined();
  expect((db.prepare(`SELECT COUNT(*) n FROM audit_log WHERE event = 'reject' AND action IN ('deposit','price_offer')`).get() as any).n).toBe(2);
});
test('"soạn tin nhắn cho chủ nhà căn thứ 2" drafts a message card for #2 without a slot, no model call', async () => {
  const second = listingsOf((await o.handleTurn({ text: SAMPLE })).blocks)[1].id;
  const before = tel.calls().filter((c) => c.agent !== 'nlu').length;
  const r = await o.handleTurn({ text: 'soạn tin nhắn cho chủ nhà căn thứ 2' });
  const cards = cardsOf(r.blocks);
  expect(cards.map((c: any) => [c.action, c.params.listing_id])).toEqual([['send_message', second]]);
  expect(cards[0].params.text).not.toContain('{{slot}}'); expect(questionOf(r.blocks)).toBeUndefined();
  expect(tel.calls().filter((c) => c.agent !== 'nlu').length).toBe(before);
});
test('"so sánh căn 1 và căn 2" compares exactly those two', async () => {
  const ids = listingsOf((await o.handleTurn({ text: SAMPLE })).blocks).map((l: any) => l.id);
  const r = await o.handleTurn({ text: 'so sánh căn 1 và căn 2' });
  const cmp = r.blocks.find((b) => b.type === 'comparison') as any;
  expect(cmp.table.map((x: any) => x.id)).toEqual(ids.slice(0, 2)); expect(questionOf(r.blocks)).toBeUndefined();
});
test('vague intent options do what they say (compare / draft message)', async () => {
  await o.handleTurn({ text: SAMPLE });
  const q = questionOf((await o.handleTurn({ text: 'ok' })).blocks); expect(q.id).toMatch(/^vague_intent/);
  const r1 = await o.handleTurn({ quick_reply: { question_id: q.id, value: 'compare' } });
  expect(r1.blocks.some((b) => b.type === 'comparison')).toBe(true);
  const q2 = questionOf((await o.handleTurn({ text: 'ok' })).blocks);
  const r2 = await o.handleTurn({ quick_reply: { question_id: q2.id, value: 'draft_message' } });
  expect(cardsOf(r2.blocks).map((c: any) => c.action)).toEqual(['book_viewing', 'send_message']); // the message already waits with its booking
});

test('household answer to the bedrooms question is inferred and explained; "khoảng" budget is explained; one result sentence', async () => {
  await o.handleTurn({ text: 'tìm nhà ở Thủ Đức' });
  const r1 = await o.handleTurn({ text: 'khoảng 15 triệu' });
  const a1 = (r1.blocks.find((b) => b.type === 'assumptions') as any).items.map((i: any) => i.text).join(' ');
  expect(a1).toContain('khoảng 15 triệu'); expect(a1).toContain('16,5 triệu');
  const t1 = (r1.blocks.find((b) => b.type === 'text') as any).text as string;
  expect(t1.match(/Mình/g)?.length ?? 0).toBeLessThanOrEqual(1);
  expect(questionOf(r1.blocks)).toBeTruthy();
  const r2 = await o.handleTurn({ text: 'nhà mình có 2 người lớn và 1 em bé' });
  const a2 = (r2.blocks.find((b) => b.type === 'assumptions') as any)?.items.map((i: any) => i.text).join(' ') ?? '';
  expect(a2).toContain('2 phòng ngủ'); expect(a2).toContain('người lớn');
  expect(questionOf(r1.blocks).id).toBe('missing_required:bedrooms');
  expect(questionOf(r2.blocks)?.id).not.toBe('missing_required:bedrooms');
});

/** Same app, but the model answers with the given nlu patch. */
function withNluPatch(patch: unknown[]) {
  const svc = createListingService(db, 'secret');
  const tools = createTools({ svc, gate, now: () => NOW, bookedKeys: createCommitLogRepo(db).bookedKeys });
  const json = JSON.stringify({ intent: 'search', goals: ['search'], patch, refs: [], places_raw: [], vague: [] });
  return createOrchestrator({ db, svc, gate, llm: llmReturning([json]), tools, telemetry: tel, clock: () => NOW, viewer: () => viewer, secret: 'secret' });
}
const assumptionsOf = (bs: AssistantBlock[]) => ((bs.find((b) => b.type === 'assumptions') as any)?.items ?? []) as { key: string; text: string }[];
test('two districts in one model span → listings from both districts', async () => {
  const r = await withNluPatch([{ key: 'areas', raw: 'thủ đức bình thạnh', mode: 'explicit' }, { key: 'budget_max_vnd', raw: '10tr đổ lại', mode: 'explicit' }])
    .handleTurn({ text: 'Tìm nhà khu vực thủ đức bình thạnh, giá 10tr đổ lại' });
  expect(assumptionsOf(r.blocks).find((a) => a.key === 'areas')?.text).toBe('Khu vực: Thủ Đức, Bình Thạnh');
  expect(listingsOf(r.blocks).map((l: any) => l.id).sort()).toEqual(['L007', 'L009', 'L023']);
});
const GUESS = [{ key: 'areas', raw: 'Thảo Điền', value: ['Thủ Đức'], mode: 'explicit' }, { key: 'budget_max_vnd', raw: 'chục triệu', plain: '10 triệu', mode: 'explicit' }];
test('values guessed by the model are used and shown as guesses', async () => {
  const r = await withNluPatch(GUESS).handleTurn({ text: 'tìm nhà Thảo Điền giá chục triệu' });
  expect(assumptionsOf(r.blocks).map((a) => a.text)).toEqual(['Khu vực: Thủ Đức (suy từ "Thảo Điền")', 'Ngân sách tối đa: 10 triệu (suy từ "chục triệu")']);
  expect(briefRepo.load('R1').budget_max_vnd).toMatchObject({ value: 10e6, status: 'inferred' });
  expect(listingsOf(r.blocks).map((l: any) => l.id)).toEqual(['L023']);
});
test('a guess that differs from a confirmed criterion asks old or new instead of being ignored', async () => {
  await o.handleTurn({ text: 'tìm căn Bình Thạnh 2 phòng ngủ tối đa 12 triệu' });
  const r = await withNluPatch([GUESS[0]]).handleTurn({ text: 'thôi qua Thảo Điền' });
  expect(questionOf(r.blocks)).toMatchObject({ id: 'conflict:areas', options: [{ label: 'Bình Thạnh', value: 'old' }, { label: 'Thủ Đức', value: 'new' }] });
  expect(briefRepo.load('R1').areas?.value).toEqual(['Bình Thạnh']);
});

// ---- every nlu intent gets an answer ----
let modelSaw: ReturnType<typeof llmReturning>;
/** Same app and DB, but the model returns exactly this nlu output. */
function withNlu(out: Partial<NluOutput>) {
  const svc = createListingService(db, 'secret');
  const tools = createTools({ svc, gate, now: () => NOW, bookedKeys: createCommitLogRepo(db).bookedKeys });
  const json = JSON.stringify({ intent: 'unknown', goals: [], patch: [], refs: [], places_raw: [], vague: [], ...out });
  modelSaw = llmReturning([json]);
  return createOrchestrator({ db, svc, gate, llm: modelSaw, tools, telemetry: tel, clock: () => NOW, viewer: () => viewer, secret: 'secret' });
}
const textOf = (bs: AssistantBlock[]) => ((bs.find((b) => b.type === 'text') as any)?.text ?? '') as string;
/** What the user reads as the answer: the reply text or a comparison. A question or notice alone is not one. */
const answerOf = (bs: AssistantBlock[]) => textOf(bs) || (((bs.find((b) => b.type === 'comparison') as any)?.text ?? '') as string);
const SEARCH = 'tìm căn Bình Thạnh 2 phòng ngủ tối đa 15 triệu';
const FREE = 'câu tự do nào đó'; // not matched by the fast path, so the label alone decides
for (const intent of INTENTS) {
  test(`intent "${intent}" always gets an answer and at most one question (no results yet / with results)`, async () => {
    const before = await withNlu({ intent }).handleTurn({ text: FREE });
    expect(answerOf(before.blocks)).not.toBe(''); expect(before.blocks.filter((b) => b.type === 'question').length).toBeLessThanOrEqual(1);
    await o.handleTurn({ text: SEARCH });
    const after = await withNlu({ intent }).handleTurn({ text: FREE });
    expect(answerOf(after.blocks)).not.toBe(''); expect(after.blocks.filter((b) => b.type === 'question').length).toBeLessThanOrEqual(1);
  });
}
test('smalltalk introduces the assistant, then keeps the one useful question', async () => {
  const r = await withNlu({ intent: 'smalltalk' }).handleTurn({ text: 'bạn là ai á' });
  expect(textOf(r.blocks)).toMatch(/trợ lý tìm nhà/); expect(questionOf(r.blocks).id).toBe('missing_required:areas');
});
test('unknown says so and lists what the app can do', async () => {
  expect(textOf((await withNlu({ intent: 'unknown' }).handleTurn({ text: 'asdf qwer' })).blocks)).toMatch(/chưa hiểu/);
});
test('ask_listing_info: "căn này" is the focused listing; an index picks that listing; otherwise asks which one', async () => {
  const ids = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id);
  const ask = await withNlu({ intent: 'ask_listing_info' }).handleTurn({ text: 'có chỗ để xe không' });
  expect(questionOf(ask.blocks).id).toMatch(/^unclear_reference/); expect(questionOf(ask.blocks).options).toHaveLength(ids.length);
  const second = await withNlu({ intent: 'ask_listing_info', refs: [{ raw: 'căn thứ 2', index: 1 }] }).handleTurn({ text: 'căn thứ 2 có chỗ để xe không' });
  expect(textOf(second.blocks)).toContain(ids[1]); expect(textOf(second.blocks)).toMatch(/chỗ để xe/);
  const same = await withNlu({ intent: 'ask_listing_info', refs: [{ raw: 'căn này' }] }).handleTurn({ text: 'căn này nuôi mèo được không' });
  expect(textOf(same.blocks)).toContain(ids[1]); expect(questionOf(same.blocks)).toBeUndefined(); expect(cardsOf(same.blocks)).toEqual([]);
});
test('book without naming a listing: the focused one is used; none focused → asks which one', async () => {
  await o.handleTurn({ text: `${SEARCH}, xem thứ 7 này` });
  const which = await withNlu({ intent: 'book' }).handleTurn({ text: 'đặt lịch xem đi' });
  expect(questionOf(which.blocks).id).toMatch(/^unclear_reference/); expect(cardsOf(which.blocks)).toEqual([]);
  const list = questionOf(which.blocks).options.map((x: any) => x.value);
  const pick = list.findIndex((id: string) => data.listings.find((l: any) => l.id === id).viewing_slots.some((s: string) => s.startsWith('2026-12-19')));
  await withNlu({ intent: 'ask_listing_info', refs: [{ raw: 'câu tự do', by: 'order', index: pick }] }).handleTurn({ text: FREE });
  const r = await withNlu({ intent: 'book' }).handleTurn({ text: 'đặt lịch xem đi' });
  expect(cardsOf(r.blocks).find((c: any) => c.action === 'book_viewing').params.listing_id).toBe(list[pick]);
  expect((db.prepare('SELECT COUNT(*) n FROM bookings').get() as any).n).toBe(0);
});
test('a listing chosen before any viewing date: asks when with its free slots, then a typed date makes the card', async () => {
  await o.handleTurn({ text: SEARCH });
  const r = await o.handleTurn({ text: 'căn thứ 1' });
  const q = questionOf(r.blocks); expect(q.id).toBe('missing_required:viewing_time'); expect(q.options.length).toBeGreaterThan(0);
  const date = (q.options[0].value as string).slice(0, 10); const [, m, d] = date.split('-');
  const r2 = await o.handleTurn({ text: `chắc là ${Number(d)}/${Number(m)} đó` });
  expect(cardsOf(r2.blocks)[0]).toMatchObject({ action: 'book_viewing' }); expect(cardsOf(r2.blocks)[0].params.slot.startsWith(date)).toBe(true);
});
test('compare / draft / book with nothing found yet say a list is needed first', async () => {
  for (const intent of ['compare', 'draft_message', 'book'] as const) {
    const r = await withNlu({ intent }).handleTurn({ text: FREE });
    expect(textOf(r.blocks)).toMatch(/danh sách căn/); expect(cardsOf(r.blocks)).toEqual([]);
  }
});
test('edit_brief that changes nothing shows the criteria in use', async () => {
  await o.handleTurn({ text: SEARCH });
  const t = textOf((await withNlu({ intent: 'edit_brief' }).handleTurn({ text: 'sửa tiêu chí' })).blocks);
  expect(t).toContain('Bình Thạnh'); expect(t).toContain('15 triệu');
});
test('the label drives the action when the model forgets goals', async () => {
  await o.handleTurn({ text: SEARCH });
  expect((await withNlu({ intent: 'compare' }).handleTurn({ text: FREE })).blocks.some((b) => b.type === 'comparison')).toBe(true);
  expect(cardsOf((await withNlu({ intent: 'draft_message', refs: [{ raw: 'câu tự do', by: 'order', index: 0 }] }).handleTurn({ text: FREE })).blocks).map((c: any) => c.action)).toEqual(['send_message']);
});
test('after "which listing?", picking one answers the original question instead of booking it', async () => {
  await o.handleTurn({ text: SEARCH });
  const q = questionOf((await withNlu({ intent: 'ask_listing_info' }).handleTurn({ text: 'có chỗ để xe không' })).blocks);
  const r = await o.handleTurn({ quick_reply: { question_id: q.id, value: q.options[1].value } });
  expect(textOf(r.blocks)).toContain(q.options[1].value); expect(textOf(r.blocks)).toMatch(/chỗ để xe/); expect(cardsOf(r.blocks)).toEqual([]);
});

// ---- answering a pending question in words ----
/** Only a value the model guessed is asked about; what the user states outright is applied. */
const toConflict = async (goals = ['search']) => {
  await o.handleTurn({ text: SEARCH });
  return questionOf((await withNlu({ intent: 'search', goals, patch: [{ key: 'areas', raw: 'khu Hạnh Thông', value: ['Gò Vấp'], mode: 'explicit' }] }).handleTurn({ text: 'còn khu Hạnh Thông thì sao' })).blocks);
};
test('restating either value, or a third one, answers the conflict question instead of repeating it', async () => {
  for (const [said, area] of [['gò vấp á', 'Gò Vấp'], ['vẫn ở bình thạnh nhé bạn', 'Bình Thạnh'], ['thôi ở phú nhuận luôn', 'Phú Nhuận']]) {
    briefRepo.save('R1', {}); o.newSession();
    expect((await toConflict()).id).toBe('conflict:areas');
    const r = await o.handleTurn({ text: said });
    expect(questionOf(r.blocks)?.id ?? '').not.toMatch(/conflict/);
    expect(briefRepo.load('R1').areas).toMatchObject({ value: [area], status: 'confirmed' }); expect(briefRepo.load('R1').areas!.pending_conflict).toBeUndefined();
    expect(listingsOf(r.blocks).length).toBeGreaterThan(0); expect(listingsOf(r.blocks).every((l: any) => l.area.includes(area))).toBe(true);
  }
});
test('an indirect answer ("cái mới đi"): the model sees the question, its choice is applied and shown', async () => {
  await toConflict();
  const r = await withNlu({ intent: 'edit_brief', answer: 2 }).handleTurn({ text: 'cái mới đi' });
  expect(modelSaw.reqs[0].user).toContain('2. Gò Vấp');
  expect(briefRepo.load('R1').areas).toMatchObject({ value: ['Gò Vấp'], status: 'confirmed' });
  expect(assumptionsOf(r.blocks).map((a) => a.text)).toContain('Khu vực: Gò Vấp'); expect(listingsOf(r.blocks).length).toBeGreaterThan(0);
});
test('a choice that is not on the list, or one attached to smalltalk, changes nothing', async () => {
  await toConflict();
  for (const out of [{ intent: 'edit_brief', answer: 9 }, { intent: 'smalltalk', answer: 2 }] as const) {
    const r = await withNlu(out).handleTurn({ text: FREE });
    expect(briefRepo.load('R1').areas?.value).toEqual(['Bình Thạnh']); expect(questionOf(r.blocks).id).toBe('conflict:areas');
  }
});

// ---- no results: always a way forward ----
const EMPTY = 'tìm căn ở Quận 11 2 phòng ngủ tối đa 10 triệu';
test('no results → says why and offers changes; each button gives exactly the number of listings it promises', async () => {
  const start = async () => { briefRepo.save('R1', {}); o.newSession(); return o.handleTurn({ text: EMPTY }); };
  const r = await start(); const q = questionOf(r.blocks);
  expect(textOf(r.blocks)).toMatch(/Quận 11.*chưa có tin/); expect(q.id).toMatch(/^relax/); expect(q.options.length).toBeGreaterThan(1);
  for (const opt of q.options) {
    await start();
    const r2 = await o.handleTurn({ quick_reply: { question_id: q.id, value: opt.value } });
    expect(textOf(r2.blocks)).toContain(`${/\((\d+) căn\)/.exec(opt.label)![1]} căn`); expect(listingsOf(r2.blocks).length).toBeGreaterThan(0);
  }
});
test('typing a new area after "no results" just uses it; an option the server never offered is ignored', async () => {
  const q = questionOf((await o.handleTurn({ text: EMPTY })).blocks);
  await o.handleTurn({ quick_reply: { question_id: q.id, value: 'relax|[{"key":"areas","value":["Quận 1"]}]' } });
  expect(briefRepo.load('R1').areas?.value).toEqual(['Quận 11']);
  const r = await o.handleTurn({ text: 'vậy ở thủ đức đi bạn' });
  expect(questionOf(r.blocks)?.id ?? '').not.toMatch(/conflict/); expect(listingsOf(r.blocks).map((l: any) => l.id)).toEqual(['L023']);
});
test('a multi-step request with no results continues after a change is picked', async () => {
  const q = questionOf((await o.handleTurn({ text: 'Tìm căn ở Quận 11 dưới 12 triệu 2 phòng ngủ và soạn tin nhắn cho chủ nhà căn tốt nhất' })).blocks);
  expect(q.id).toMatch(/^relax/);
  const r = await o.handleTurn({ quick_reply: { question_id: q.id, value: q.options[0].value } });
  expect(cardsOf(r.blocks).map((c: any) => c.action)).toContain('send_message');
});
test('an answer in words also resumes the goals on hold, after a conflict and after no results', async () => {
  const DRAFT = ' và soạn tin nhắn cho chủ nhà căn tốt nhất';
  expect((await toConflict(['search', 'draft_message:best'])).id).toBe('conflict:areas');
  expect(cardsOf((await o.handleTurn({ text: 'gò vấp á' })).blocks).map((c: any) => c.action)).toContain('send_message');
  briefRepo.save('R1', {}); o.newSession();
  await o.handleTurn({ text: `${EMPTY}${DRAFT}` });
  expect(cardsOf((await o.handleTurn({ text: 'vậy ở thủ đức đi bạn' })).blocks).map((c: any) => c.action)).toContain('send_message');
});
test('a stated value beats a contradicting choice from the model', async () => {
  await toConflict();
  await withNlu({ intent: 'edit_brief', answer: 1, patch: [{ key: 'areas', raw: 'phú nhuận', mode: 'explicit' }] }).handleTurn({ text: 'thôi phú nhuận đi' });
  expect(briefRepo.load('R1').areas).toMatchObject({ value: ['Phú Nhuận'], status: 'confirmed' });
});
test('criteria stated along with the choice are applied too, a changed one is named', async () => {
  await toConflict();
  const r = await withNlu({ intent: 'edit_brief', answer: 2, patch: [{ key: 'size_min_m2', raw: 'từ 30m2', mode: 'explicit' }, { key: 'bedrooms', raw: '1 phòng ngủ', mode: 'explicit' }] })
    .handleTurn({ text: 'cái mới đi, từ 30m2, 1 phòng ngủ' });
  const b = briefRepo.load('R1');
  expect(b.areas?.value).toEqual(['Gò Vấp']); expect(b.size_min_m2?.value).toBe(30); expect(b.bedrooms).toMatchObject({ value: 1, status: 'confirmed' });
  expect(textOf(r.blocks)).toContain('2 phòng ngủ → 1 phòng ngủ'); expect(questionOf(r.blocks)?.id ?? '').not.toMatch(/conflict/);
  expect(assumptionsOf(r.blocks).map((a) => a.key)).toEqual(expect.arrayContaining(['areas', 'size_min_m2', 'bedrooms']));
});
test('no criteria yet: says how many listings there are and asks, without listing arbitrary ones', async () => {
  const r = await withNlu({ intent: 'search', goals: ['search'] }).handleTurn({ text: 'Mình muốn thuê nhà' });
  expect(textOf(r.blocks)).toMatch(/^Mình đang có \d+ căn/); expect(textOf(r.blocks)).not.toMatch(/tiêu chí/);
  expect(listingsOf(r.blocks)).toEqual([]); expect(questionOf(r.blocks).id).toBe('missing_required:areas');
  expect(createBriefRepo(db).getState('R1').seen_ids).toEqual([]); // nothing was shown, so nothing counts as seen
  const next = await o.handleTurn({ quick_reply: { question_id: 'missing_required:areas', value: 'Gò Vấp' } });
  expect(listingsOf(next.blocks).length).toBeGreaterThan(0); expect(listingsOf(next.blocks).every((l: any) => l.labels.budget_status !== 'within')).toBe(true);
});
test('one criterion is enough to search provisionally; a viewing date alone is not', async () => {
  expect(listingsOf((await withNlu({ intent: 'search', goals: ['search'], patch: [{ key: 'bedrooms', raw: '2 phòng ngủ', mode: 'explicit' }] }).handleTurn({ text: 'tìm nhà 2 phòng ngủ' })).blocks).length).toBeGreaterThan(0);
  briefRepo.save('R1', {}); o.newSession();
  expect(listingsOf((await withNlu({ intent: 'search', goals: ['search'], patch: [{ key: 'viewing_date', raw: 'thứ 7 này', mode: 'explicit' }] }).handleTurn({ text: 'thứ 7 này đi xem nhà' })).blocks)).toEqual([]);
});

// ---- changing the viewing day or time while a booking card is pending ----
const pendingBooking = () => gate.listPending().find((c) => c.action === 'book_viewing') as any;
const pendingMessage = () => gate.listPending().find((c) => c.action === 'send_message') as any;
test('a new day replaces the booking card at once: the old one cannot be confirmed, the edited message is kept', async () => {
  await o.handleTurn({ text: SAMPLE });
  const old = pendingBooking();
  gate.edit(pendingMessage().id, { text: `${pendingMessage().params.text} Em có xe máy.` });
  const r = await o.handleTurn({ text: 'à đổi sang thứ 3 nha' });
  expect(questionOf(r.blocks)).toBeUndefined(); expect(textOf(r.blocks)).toContain('T7 19/12 → T3 22/12');
  expect(gate.execute(old.id, old.token)).toEqual({ ok: false, reason: 'cancelled' });
  expect(textOf(r.blocks)).toMatch(/huỷ thẻ/); expect(cardsOf(r.blocks)).toHaveLength(2);
  expect(pendingBooking().params).toMatchObject({ listing_id: old.params.listing_id, slot: '2026-12-22T19:00:00+07:00' });
  expect(pendingMessage().params.text).toMatch(/Em có xe máy\./); expect(pendingMessage().params.text).toContain('T3 22/12 19:00'); expect(pendingMessage().params.text).not.toContain('19/12');
});
test('the new day has no free slot: the old card is gone and other options are offered', async () => {
  await o.handleTurn({ text: SAMPLE }); const old = pendingBooking();
  const r = await o.handleTurn({ text: 'à đổi sang chủ nhật nha' });
  expect(gate.execute(old.id, old.token)).toEqual({ ok: false, reason: 'cancelled' });
  expect(textOf(r.blocks)).toMatch(/huỷ thẻ/); expect(questionOf(r.blocks).id).toBe(`best_no_slot:${old.params.listing_id}`); expect(gate.listPending()).toEqual([]);
});
test('taking the old day back prepares the same booking again, not a list of homes', async () => {
  await o.handleTurn({ text: SAMPLE }); const old = pendingBooking();
  for (const day of ['thứ 3', 'chủ nhật']) { // with and without a free slot on the other day
    const undo = (assumptionsOf((await o.handleTurn({ text: `à đổi sang ${day} nha` })).blocks) as any[]).find((a) => a.key === 'viewing_date').undo;
    const r = await o.handleTurn({ quick_reply: { question_id: 'undo:viewing_date', value: undo.value } });
    expect(bookCardOf(r.blocks)?.params).toEqual(old.params); expect(listingsOf(r.blocks).length).toBeLessThanOrEqual(1);
  }
});
test('switching to another listing cancels the card of the first one, even when the new one has no slot that day', async () => {
  await o.handleTurn({ text: 'tìm căn 2 phòng ngủ ở Phú Nhuận tối đa 12 triệu nuôi mèo, xem thứ 7 này' });
  await o.handleTurn({ text: 'chọn căn 1' }); const old = pendingBooking(); expect(old.params.listing_id).toBe('L002');
  const r = await o.handleTurn({ text: 'chọn căn 2' });
  expect(questionOf(r.blocks).id).toBe('best_no_slot:L006');
  expect(gate.execute(old.id, old.token)).toEqual({ ok: false, reason: 'cancelled' }); expect(gate.listPending()).toEqual([]);
  expect(JSON.stringify(r.blocks)).toMatch(/huỷ thẻ đặt lịch căn L002/);
});
test('asking about another listing does not cancel the card', async () => {
  await o.handleTurn({ text: SAMPLE }); const old = pendingBooking();
  await withNlu({ intent: 'ask_listing_info', refs: [{ raw: 'căn 2', index: 1 }] }).handleTurn({ text: 'căn 2 có máy giặt không' });
  expect(pendingBooking()?.id).toBe(old.id);
});
test('a new day after the viewing was confirmed: a card for the new day, and the confirmed one is said to remain', async () => {
  await o.handleTurn({ text: SAMPLE }); const old = pendingBooking(); expect(gate.execute(old.id, old.token).ok).toBe(true);
  const r = await o.handleTurn({ text: 'à đổi sang thứ 3 nha' });
  expect(bookCardOf(r.blocks).params).toMatchObject({ listing_id: old.params.listing_id, slot: '2026-12-22T19:00:00+07:00' });
  expect(JSON.stringify(r.blocks)).toMatch(/T7 19\/12 10:00 đã xác nhận vẫn còn/);
  expect((db.prepare('SELECT COUNT(*) n FROM bookings').get() as any).n).toBe(1);
});
test('homes slightly over budget are never called matching', async () => {
  const r = await o.handleTurn({ text: 'tìm căn 2 phòng ngủ ở Phú Nhuận tối đa 10 triệu nuôi mèo' });
  expect(listingsOf(r.blocks).map((l: any) => l.labels.budget_status)).toEqual(['over']);
  expect(textOf(r.blocks)).not.toMatch(/phù hợp/); expect(textOf(r.blocks)).toMatch(/Không có căn nào đúng ngân sách/);
});
test('a new time re-books the same listing at that time; a booking without a message stays without one', async () => {
  await o.handleTurn({ text: SAMPLE }); const old = pendingBooking(); gate.cancel(pendingMessage().id);
  const later = data.listings.find((l: any) => l.id === old.params.listing_id).viewing_slots.find((s: string) => s.startsWith('2026-12-19') && s !== old.params.slot);
  await o.handleTurn({ text: `${Number(later.slice(11, 13))}h nhé bạn` });
  expect(pendingBooking().params).toMatchObject({ listing_id: old.params.listing_id, slot: later }); expect(pendingBooking().id).not.toBe(old.id);
  expect(pendingMessage()).toBeUndefined();
});

// ---- "Có căn nào mới không?" ----
const NEW_Q = 'Có căn nào mới không?';
const addListing = (id: string, over: Record<string, unknown>) => importDataset(svc, { listings: [{ ...data.listings.find((l: any) => l.id === 'L012'), id, lat: 10.83, lng: 106.72, contact: { owner_id: `U-${id}`, name: 'Anh Test', phone: '0900000000' }, ...over }] }, 'append', { onReplace() {} });
test('listings that were already there are not "new", even if not shown before', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id);
  o.newSession();
  const r = await o.handleTurn({ text: NEW_Q });
  expect(textOf(r.blocks)).toMatch(/^Chưa có căn mới/); expect(questionOf(r.blocks)).toBeUndefined();
  const rest = listingsOf(r.blocks).map((l: any) => l.id);
  expect(rest.filter((id: string) => shown.includes(id))).toEqual([]);
  if (rest.length) expect(textOf(r.blocks)).toContain(`${rest.length} căn`);
});
test('a listing loaded after the last search is new whatever its posting date, once; a repost of a known home is not', async () => {
  await o.handleTurn({ text: SEARCH });
  addListing('L901', { posted_at: '2026-11-01T08:00:00+07:00' });
  const known = data.listings.find((l: any) => l.id === 'L012');
  importDataset(svc, { listings: [{ ...known, id: 'L902', posted_at: '2026-12-16T08:00:00+07:00' }] }, 'append', { onReplace() {} });
  const r = await o.handleTurn({ text: NEW_Q });
  expect(textOf(r.blocks)).toMatch(/^Có 1 căn mới/); expect(listingsOf(r.blocks).map((l: any) => l.id)).toEqual(['L901']);
  expect(textOf((await o.handleTurn({ text: NEW_Q })).blocks)).toMatch(/^Chưa có căn mới/);
});
test('asked before any search, it just searches; nothing new keeps the current list usable', async () => {
  expect(textOf((await o.handleTurn({ text: NEW_Q })).blocks)).toMatch(/^Mình đang có \d+ căn/);
  await o.handleTurn({ text: 'tìm căn Thủ Đức 2 phòng ngủ tối đa 8 triệu' });
  expect(listingsOf((await o.handleTurn({ text: NEW_Q })).blocks)).toEqual([]);
  expect(textOf((await o.handleTurn({ text: 'căn thứ 1' })).blocks)).toContain('L023');
});

// ---- what the message states outright is read by code, whatever the model returned ----
const SAT = '2026-12-19';
const bookCardOf = (bs: AssistantBlock[]) => cardsOf(bs).find((c: any) => c.action === 'book_viewing') as any;
const day = (raw: string, mode = 'explicit') => ({ key: 'viewing_date' as const, raw, mode: mode as 'explicit' });
test('a booking message gets a card for the listing and day it names, even if the model only saw a changed day', async () => {
  const ids = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id);
  const r = await withNlu({ intent: 'edit_brief', patch: [day('thứ 7')] }).handleTurn({ text: 'đặt lịch căn 2 thứ 7 nha' });
  expect(bookCardOf(r.blocks)?.params).toMatchObject({ listing_id: ids[1] }); expect(bookCardOf(r.blocks).params.slot.startsWith(SAT)).toBe(true);
});
test('"căn 1" is the first listing and the day is read from the words, whatever the model returned', async () => {
  const ids = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id);
  const r = await withNlu({ intent: 'book', goals: ['book:best'], refs: [{ raw: 'căn 1', index: 1 }], vague: [{ key: 'viewing_date', raw: 'thứ 7' }] }).handleTurn({ text: 'đặt lịch căn 1 thứ 7 luôn đi' });
  expect(bookCardOf(r.blocks)?.params).toMatchObject({ listing_id: ids[0] }); expect(bookCardOf(r.blocks).params.slot.startsWith(SAT)).toBe(true);
  expect(questionOf(r.blocks)).toBeUndefined();
});
test('a day for a viewing with no listing named asks which listing instead of searching again', async () => {
  const ids = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id);
  const r = await withNlu({ intent: 'search', goals: ['search'], patch: [day('thứ 7')] }).handleTurn({ text: 'đặt lịch xem thứ 7 nha' });
  expect(questionOf(r.blocks)).toMatchObject({ id: 'unclear_reference:' }); expect(listingsOf(r.blocks)).toEqual([]);
  const picked = await o.handleTurn({ quick_reply: { question_id: questionOf(r.blocks).id, value: ids[2] } });
  expect(bookCardOf(picked.blocks)?.params).toMatchObject({ listing_id: ids[2] });
});
test('a listing named by its id is booked, in the first message and in a new session', async () => {
  const r = await o.handleTurn({ text: '2PN Bình Thạnh dưới 12 triệu nuôi mèo, đặt lịch xem căn L012 thứ 7 giúp mình' });
  expect(bookCardOf(r.blocks)?.params).toMatchObject({ listing_id: 'L012' }); expect(bookCardOf(r.blocks).params.slot.startsWith(SAT)).toBe(true);
  o.newSession();
  const again = await o.handleTurn({ text: 'đặt thêm lịch xem căn L013 thứ 7 luôn' });
  expect(bookCardOf(again.blocks)?.params).toMatchObject({ listing_id: 'L013' }); expect(textOf(again.blocks)).not.toMatch(/danh sách/);
});
test('two goals without saying which listing: asks which, never "no results"', async () => {
  await o.handleTurn({ text: SEARCH });
  const r = await withNlu({ intent: 'book', goals: ['book:best', 'draft_message:best'], patch: [day('thứ 7')] }).handleTurn({ text: 'đặt lịch thứ 7 rồi soạn tin luôn' });
  expect(textOf(r.blocks)).not.toMatch(/Chưa có căn nào khớp/); expect(questionOf(r.blocks)).toMatchObject({ id: 'unclear_reference:' });
});
test('a question about one listing does not change the saved criteria', async () => {
  const ids = listingsOf((await o.handleTurn({ text: `${SEARCH} nuôi mèo` })).blocks).map((l: any) => l.id);
  const r = await withNlu({ intent: 'ask_listing_info', patch: [{ key: 'pet', raw: 'nuôi chó được không', mode: 'explicit' }], refs: [{ raw: 'căn 3', index: 2 }] }).handleTurn({ text: 'căn 3 nuôi chó được không' });
  expect(briefRepo.load('R1').pet).toMatchObject({ value: 'cat' }); expect(briefRepo.load('R1').pet?.pending_conflict).toBeUndefined();
  expect(questionOf(r.blocks)).toBeUndefined(); expect(textOf(r.blocks)).toContain(ids[2]);
});
test('"trừ X" removes districts instead of searching them, and narrowing later raises no old/new question', async () => {
  const text = '2 phòng ngủ dưới 12 triệu, ở đâu cũng được trừ Quận 7 với Thủ Đức';
  const r = await withNlu({ intent: 'search', goals: ['search'], patch: [{ key: 'areas', raw: 'Quận 7 với Thủ Đức', mode: 'explicit' }, { key: 'bedrooms', raw: '2 phòng ngủ', mode: 'explicit' }, { key: 'budget_max_vnd', raw: 'dưới 12 triệu', mode: 'explicit' }] }).handleTurn({ text });
  const areas = briefRepo.load('R1').areas?.value as string[];
  expect(areas.length).toBeGreaterThan(1); expect(areas).not.toContain('Quận 7'); expect(areas).not.toContain('Thủ Đức');
  expect(listingsOf(r.blocks).length).toBeGreaterThan(0); expect(listingsOf(r.blocks).every((l: any) => !/Quận 7|Q\.? ?7\b|Thủ Đức/.test(l.area))).toBe(true);
  expect(assumptionsOf(r.blocks).find((a) => a.key === 'areas')?.text).toMatch(/trừ Quận 7, Thủ Đức/);
  const r2 = await o.handleTurn({ text: 'à mình không thích Gò Vấp luôn' });
  expect(questionOf(r2.blocks)?.kind).not.toBe('conflict'); expect(briefRepo.load('R1').areas?.value).toEqual(areas.filter((a) => a !== 'Gò Vấp'));
  expect(listingsOf(r2.blocks).every((l: any) => !/Gò Vấp/.test(l.area))).toBe(true);
});
test('a shortlist size the user did not ask for is ignored', async () => {
  const r = await withNlu({ intent: 'search', goals: ['search', 'rank:1'], patch: [{ key: 'areas', raw: 'Bình Thạnh', mode: 'explicit' }] }).handleTurn({ text: 'thôi lấy Bình Thạnh đi' });
  expect(listingsOf(r.blocks).length).toBeGreaterThan(1);
});
for (const intent of ['new_listings', 'search'] as const) {
  test(`asking what is new answers about new listings even when the model adds a search goal (${intent})`, async () => {
    await o.handleTurn({ text: SEARCH });
    const r = await withNlu({ intent, goals: ['search'] }).handleTurn({ text: 'dạo này bên bạn có thêm căn nào mới hợp với tiêu chí của mình không vậy ha' });
    expect(textOf(r.blocks)).toMatch(/^Chưa có căn mới/);
  });
}
test('a place the message does not name is not reported as missing', async () => {
  await o.handleTurn({ text: SEARCH });
  const r = await withNlu({ intent: 'compare', goals: ['distance:landmark'], places_raw: ['gần nhất'] }).handleTurn({ text: 'căn nào gần nhất vậy' });
  expect(JSON.stringify(r.blocks)).not.toMatch(/Chưa có dữ liệu địa điểm/);
});
test('the composer is given prices as text and code-computed facts', async () => {
  const llm = withNlu({ intent: 'compare', goals: ['compare'] }); await o.handleTurn({ text: SEARCH });
  await llm.handleTurn({ text: 'so sánh mấy căn này giúp mình' });
  const sent = modelSaw.reqs.find((q) => q.agent === 'composer')!.user;
  expect(sent).toMatch(/"price":"[\d,]+ triệu"/); expect(sent).toMatch(/"facts":\{/); expect(sent).not.toMatch(/price_tr/);
});
test('another district, one of those chosen or a new one, replaces the choice directly', async () => {
  await o.handleTurn({ text: 'tìm căn Bình Thạnh hoặc Phú Nhuận 2 phòng ngủ tối đa 12 triệu' });
  const r = await o.handleTurn({ text: 'thôi lấy Bình Thạnh đi' });
  expect(questionOf(r.blocks)?.id ?? '').not.toMatch(/^conflict/); expect(briefRepo.load('R1').areas?.value).toEqual(['Bình Thạnh']);
  expect(listingsOf(r.blocks).length).toBeGreaterThan(0); expect(listingsOf(r.blocks).every((l: any) => /Bình Thạnh/.test(l.area))).toBe(true);
  const r2 = await o.handleTurn({ text: 'thôi lấy Gò Vấp đi' });
  expect(questionOf(r2.blocks)?.id ?? '').not.toMatch(/^conflict/); expect(briefRepo.load('R1').areas?.value).toEqual(['Gò Vấp']);
});

// ---- distance questions about the list on screen ----
const ascending = (xs: number[]) => xs.length > 1 && xs.every((x, i) => i === 0 || xs[i - 1] <= x);
test('which listing is closer to a known place: code states the distances in order, without a new search or the composer', async () => {
  const before = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id);
  const r = await withNlu({ intent: 'compare', goals: ['distance:landmark'], places_raw: ['quận 1'] }).handleTurn({ text: 'vậy so với quận 1' });
  const ls = listingsOf(r.blocks);
  expect(ls.map((l: any) => l.id).sort()).toEqual([...before].sort());
  expect(ascending(ls.map((l: any) => l.distance.km))).toBe(true);
  const text = textOf(r.blocks);
  expect(text).toMatch(/^Quãng đường ước tính tới Chợ Bến Thành, từ gần đến xa: /);
  expect(ascending(ls.map((l: any) => text.indexOf(`${l.id} ≈ ${String(l.distance.km).replace('.', ',')} km`)))).toBe(true);
  expect(modelSaw.reqs.some((x) => x.agent === 'composer')).toBe(false);
  // the order on screen is the order "căn 1" now refers to
  const pick = await o.handleTurn({ text: 'căn 1' });
  expect(JSON.stringify(pick.blocks)).toContain(ls[0].id);
});
test('a place named while a list is shown gets its distances stated even when the model calls it a search', async () => {
  await o.handleTurn({ text: SEARCH });
  const r = await withNlu({ intent: 'search', goals: ['search'], patch: [{ key: 'landmark', raw: 'quận 1', mode: 'explicit' }] }).handleTurn({ text: 'vậy so với quận 1' });
  expect(textOf(r.blocks)).toMatch(/Quãng đường ước tính tới Chợ Bến Thành, từ gần đến xa: /);
});
test('a distance question about a place without data says only that: no comparison, no composer call', async () => {
  await o.handleTurn({ text: SEARCH });
  const r = await withNlu({ intent: 'compare', goals: ['compare', 'distance:landmark'], places_raw: ['ngã tư thủ đức'] })
    .handleTurn({ text: '3 căn này thì căn nào xa hơn từ ngã tư thủ đức á' });
  expect(textOf(r.blocks)).toBe('Chưa có dữ liệu địa điểm "ngã tư thủ đức" nên chưa tính được quãng đường.');
  expect(r.blocks.some((b) => b.type === 'comparison')).toBe(false);
  expect(modelSaw.reqs.some((x) => x.agent === 'composer')).toBe(false);
});
test('comparing by distance to a known place states the distances and still compares', async () => {
  await o.handleTurn({ text: SEARCH });
  const r = await withNlu({ intent: 'compare', goals: ['compare', 'distance:landmark'], places_raw: ['quận 1'] })
    .handleTurn({ text: 'so sánh mấy căn này về quãng đường tới quận 1' });
  expect(textOf(r.blocks)).toMatch(/^Quãng đường ước tính tới Chợ Bến Thành/);
  const table = (r.blocks.find((b) => b.type === 'comparison') as any).table;
  expect(table.length).toBeGreaterThan(1); expect(table.every((row: any) => typeof row.km === 'number')).toBe(true);
});
test('a distance question with the place already known uses it', async () => {
  await o.handleTurn({ text: SEARCH + ', gần quận 1' });
  const r = await withNlu({ intent: 'compare', goals: ['distance:landmark'] }).handleTurn({ text: 'căn nào gần hơn vậy' });
  expect(textOf(r.blocks)).toMatch(/^Quãng đường ước tính tới Chợ Bến Thành/);
});

// ---- distance to every place the model lists; the question never rewrites the search criteria ----
const PN_LIST = 'tìm căn 2 phòng ngủ ở Phú Nhuận tối đa 13 triệu nuôi mèo';
const askDistance = (places_raw: string[], text: string, o2: Partial<NluOutput> = {}) => withNlu({ intent: 'compare', goals: ['compare'], places_raw, ...o2 }).handleTurn({ text });
test('two places with data: the distances to both, each nearest first, no composer call', async () => {
  const ids = listingsOf((await o.handleTurn({ text: PN_LIST })).blocks).map((l: any) => l.id);
  const text = textOf((await askDistance(['quận 1', 'sân bay'], 'căn nào tới quận 1 hoặc sân bay gần hơn')).blocks);
  const [a, b] = text.split('Sân bay Tân Sơn Nhất');
  for (const id of ids) { expect(a).toContain(`${id} ≈`); expect(b).toContain(`${id} ≈`); }
  expect(a).toContain('Chợ Bến Thành'); expect(modelSaw.reqs.some((x) => x.agent === 'composer')).toBe(false);
});
test('one place with data and one without: the known one is answered, the other is said to be missing, in any order', async () => {
  for (const places of [['quận 1', 'thủ đức'], ['thủ đức', 'quận 1']]) {
    briefRepo.save('R1', {}); o.newSession(); await o.handleTurn({ text: PN_LIST });
    const r = await askDistance(places, `căn nào tới ${places.join(' hoặc ')} gần hơn`);
    expect(textOf(r.blocks)).toMatch(/^Quãng đường ước tính tới Chợ Bến Thành.*L002 ≈ [\d,]+ km.*Chưa có dữ liệu địa điểm "thủ đức"/);
    expect(modelSaw.reqs.some((x) => x.agent === 'composer')).toBe(false);
  }
});
test('a distance question keeps the place the user searches near', async () => {
  await o.handleTurn({ text: `${PN_LIST}, gần quận 1` }); expect(briefRepo.load('R1').landmark).toMatchObject({ value: 'P01', status: 'confirmed' });
  const r = await askDistance(['sân bay'], 'căn nào tới sân bay gần hơn');
  expect(textOf(r.blocks)).toMatch(/tới Sân bay Tân Sơn Nhất/); expect(listingsOf(r.blocks).every((l: any) => l.distance.place_id === 'P02')).toBe(true);
  expect(briefRepo.load('R1').landmark).toMatchObject({ value: 'P01', status: 'confirmed' }); expect(textOf(r.blocks)).not.toMatch(/đã đổi/);
});
test('how far one listing is: only that listing, and the list on screen stays usable', async () => {
  const ids = listingsOf((await o.handleTurn({ text: PN_LIST })).blocks).map((l: any) => l.id);
  const r = await askDistance(['sân bay'], 'căn 2 cách sân bay bao xa', { intent: 'ask_listing_info', goals: [], refs: [{ raw: 'căn 2', index: 1 }] });
  expect(listingsOf(r.blocks).map((l: any) => l.id)).toEqual([ids[1]]); expect(textOf(r.blocks)).toMatch(new RegExp(`tới Sân bay Tân Sơn Nhất: ${ids[1]} ≈ [\\d,]+ km`));
  expect(textOf((await o.handleTurn({ text: 'căn thứ 3' })).blocks)).toContain(ids[2]);
});

// ---- a listing keeps its price warning on every path ----
const STALE_ASK = /giá hiện tại.*còn trống không.*phí liên quan/;
test('choosing or messaging about a listing with an old price keeps the label and asks the owner for the current price', async () => {
  const pick = async () => { briefRepo.save('R1', {}); o.newSession(); return listingsOf((await o.handleTurn({ text: PN_LIST })).blocks).findIndex((l: any) => l.id === 'L010') + 1; };
  const chosen = await o.handleTurn({ text: `căn thứ ${await pick()}` });
  expect(listingsOf(chosen.blocks)[0]).toMatchObject({ id: 'L010', labels: { stale_price: true, budget_status: 'unconfirmed' } });
  const booked = await o.handleTurn({ quick_reply: { question_id: questionOf(chosen.blocks).id, value: '2026-12-19T15:30:00+07:00' } });
  expect(cardsOf(booked.blocks).find((c: any) => c.action === 'send_message').params.text).toMatch(STALE_ASK);
  const n = await pick();
  const draft = await withNlu({ intent: 'draft_message', refs: [{ raw: `căn ${n}`, index: n - 1 }] }).handleTurn({ text: `soạn tin cho chủ căn ${n}` });
  expect(cardsOf(draft.blocks)[0].params.text).toMatch(STALE_ASK);
});

// ---- the hour the user asked for is not free ----
test('an hour that is not free is answered as such, with the free slots of that day and the next one', async () => {
  const at = listingsOf((await o.handleTurn({ text: PN_LIST })).blocks).findIndex((l: any) => l.id === 'L010') + 1;
  await o.handleTurn({ text: `căn thứ ${at}` });
  const r = await o.handleTurn({ text: 'vào T7 tuần này 18h đc k' });
  expect(textOf(r.blocks)).toMatch(/L010 không có lịch trống lúc 18:00 ngày T7 19\/12/);
  const q = questionOf(r.blocks); expect(q.text).not.toMatch(/mấy giờ/); expect(q.options.map((x: any) => x.label)).toEqual(['T7 19/12 15:30', 'T7 26/12 10:00']);
  const next = await o.handleTurn({ quick_reply: { question_id: q.id, value: q.options[1].value } });
  expect(bookCardOf(next.blocks).params).toMatchObject({ listing_id: 'L010', slot: '2026-12-26T10:00:00+07:00' });
});

test('the model cannot be reached while reading a message: the user is told', async () => {
  const llm = { call: async () => ({ ok: false as const, error: 'http_429: slow down', call_id: 'c1', call_ids: ['c1'] }) };
  const app = createOrchestrator({ db, svc, gate, llm: llm as any, tools: createTools({ svc, gate, now: () => NOW, bookedKeys: createCommitLogRepo(db).bookedKeys }), telemetry: tel, clock: () => NOW, viewer: () => viewer, secret: 'secret' });
  const r = await app.handleTurn({ text: PN_LIST });
  expect(listingsOf(r.blocks).length).toBeGreaterThan(0);
  expect(r.blocks.filter((b: any) => b.type === 'notice' && /Không gọi được model/.test(b.text))).toHaveLength(1);
});
test('a day said after choosing a listing stays with that listing, even if the model points at another one', async () => {
  await o.handleTurn({ text: PN_LIST });
  const r = await withNlu({ intent: 'book', goals: ['book:ref'], refs: [{ raw: 'căn của chị Ngọc', index: 0 }] }).handleTurn({ text: 'đặt lịch căn của chị Ngọc đi' });
  expect(listingsOf(r.blocks).map((l: any) => l.id)).toEqual(['L010']);
  const r2 = await withNlu({ intent: 'book', goals: ['book:ref'], refs: [{ raw: 'T7 tuần này 18h', index: 0 }], patch: [{ key: 'viewing_date', raw: 'T7 tuần này', mode: 'explicit' }, { key: 'viewing_time', raw: '18h', mode: 'explicit' }] }).handleTurn({ text: 'vào T7 tuần này 18h đc k' });
  expect(textOf(r2.blocks)).toMatch(/^Căn L010 không có lịch trống lúc 18:00/);
});
test('a distance question the model also calls a search is still answered with the distances', async () => {
  await o.handleTurn({ text: PN_LIST });
  const r = await askDistance(['sân bay', 'bách khoa'], 'căn nào gần sân bay với bách khoa hơn', { intent: 'search', goals: ['search', 'distance:landmark'] });
  expect(textOf(r.blocks)).toMatch(/tới Sân bay Tân Sơn Nhất.*tới ĐH Bách Khoa/); expect(r.plan_id).toBeUndefined();
});

// ---- what the model is told about the screen ----
const stateSeen = () => JSON.parse(modelSaw.reqs.find((x) => x.agent === 'nlu')!.user.replace(/^<data>|<\/data>$/g, '')).state;
test('the model is not told about a screen when nothing is on it', async () => {
  await withNlu({ intent: 'smalltalk' }).handleTurn({ text: FREE });
  expect(stateSeen()).toBeUndefined();
});
test('the model is told how many listings are shown, which one is open and which viewing waits', async () => {
  const n = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).length;
  await withNlu({ intent: 'smalltalk' }).handleTurn({ text: FREE });
  expect(stateSeen()).toEqual({ list: n, owners: expect.any(Array) });
  const booked = await o.handleTurn({ text: 'đặt lịch căn 2 thứ 7 nha' });
  expect(cardsOf(booked.blocks).some((c: any) => c.action === 'book_viewing')).toBe(true);
  await withNlu({ intent: 'smalltalk' }).handleTurn({ text: FREE + ' nữa' });
  expect(stateSeen()).toMatchObject({ focus: expect.any(Number), card: expect.stringMatching(/^T7 19\/12 \d\d:\d\d$/) });
});

// ---- after a confirmation ----
test('a confirmed card is followed by a line saying what was done, kept in the transcript', async () => {
  const [book, msg] = cardsOf((await o.handleTurn({ text: SAMPLE })).blocks);
  expect(gate.execute(book.id, book.token).ok).toBe(true);
  expect(textOf(o.confirmed(gate.get(book.id)!))).toMatch(new RegExp(`^Đã đặt lịch xem ${book.params.listing_id} lúc T7 19/12 \\d\\d:\\d\\d\\.$`));
  expect(gate.execute(msg.id, msg.token).ok).toBe(true);
  expect(textOf(o.confirmed(gate.get(msg.id)!))).toBe(`Đã gửi tin nhắn cho chủ nhà căn ${msg.params.listing_id}.`);
  const said = o.sessions.messages(o.sessions.current('R1', NOW.toISOString()).id).slice(-2);
  expect(said.map((m) => m.role)).toEqual(['assistant', 'assistant']);
  expect(said[0].text).toMatch(/^Đã đặt lịch xem/); expect(said[1].text).toMatch(/^Đã gửi tin nhắn/);
});
test('a card that was not carried out leaves no line', async () => {
  const [book] = cardsOf((await o.handleTurn({ text: SAMPLE })).blocks);
  const n = o.sessions.messages(o.sessions.current('R1', NOW.toISOString()).id).length;
  expect(o.confirmed(gate.get(book.id)!)).toEqual([]);
  expect(o.sessions.messages(o.sessions.current('R1', NOW.toISOString()).id)).toHaveLength(n);
});

// ---- "xong chưa?" ----
const status = (text = 'xong chưa á', out: Partial<NluOutput> = {}) => withNlu({ intent: 'ask_status', ...out }).handleTurn({ text });
test('ask_status with nothing booked or waiting says so', async () => {
  expect(textOf((await status()).blocks)).toMatch(/chưa có lịch xem/);
});
test('ask_status while cards wait: both are named as waiting; nothing is carried out, re-created or searched', async () => {
  const [book, msg] = cardsOf((await o.handleTurn({ text: SAMPLE })).blocks);
  const r = await status('đặt lịch được chưa');
  expect(textOf(r.blocks)).toContain(`Lịch xem ${book.params.listing_id} lúc T7 19/12`); expect(textOf(r.blocks)).toMatch(/chưa đặt[^.]*Xác nhận/);
  expect(textOf(r.blocks)).toMatch(/Tin nhắn cho chủ nhà căn \S+ chưa gửi/);
  expect(cardsOf(r.blocks)).toEqual([]); expect(listingsOf(r.blocks)).toEqual([]);
  expect(gate.get(book.id)!.status).toBe('pending'); expect(gate.get(msg.id)!.status).toBe('pending');
  expect(db.prepare('SELECT COUNT(*) n FROM bookings').get()).toEqual({ n: 0 });
});
test('ask_status after confirming: the viewing is booked and the message still waits; after both, one sentence says so', async () => {
  const [book, msg] = cardsOf((await o.handleTurn({ text: SAMPLE })).blocks);
  expect(gate.execute(book.id, book.token).ok).toBe(true);
  expect(textOf((await status()).blocks)).toMatch(/^Đã đặt lịch xem \S+ lúc T7 19\/12 \d\d:\d\d\. Tin nhắn cho chủ nhà căn \S+ chưa gửi/);
  const m = gate.get(msg.id)!;
  expect(gate.execute(m.id, m.token).ok).toBe(true);
  expect(textOf((await status()).blocks)).toMatch(/^Đã đặt lịch xem \S+ lúc T7 19\/12 \d\d:\d\d và đã gửi tin nhắn cho chủ nhà\.$/);
});
test('ask_status states nothing new: a patch or goal the model adds is ignored', async () => {
  const [book] = cardsOf((await o.handleTurn({ text: SAMPLE })).blocks);
  const before = briefRepo.load('R1');
  const r = await status('lịch chủ nhật xong chưa', { goals: ['book:best', 'search'], patch: [{ key: 'viewing_date', raw: 'chủ nhật', mode: 'explicit' }] });
  expect(briefRepo.load('R1')).toEqual(before); expect(cardsOf(r.blocks)).toEqual([]);
  expect(gate.get(book.id)).toMatchObject({ status: 'pending', params: { slot: book.params.slot } });
});
test('the model is told about a viewing that is already confirmed', async () => {
  const [book] = cardsOf((await o.handleTurn({ text: SAMPLE })).blocks);
  gate.execute(book.id, book.token);
  await status();
  expect(stateSeen().booked).toMatch(/^T7 19\/12 \d\d:\d\d$/); expect(stateSeen().card).toBeUndefined();
});

// ---- "căn đó": the listing in focus, or a question — never the model's guess ----
test('a listing pointed at without a number and none in focus: asks which one', async () => {
  for (const [intent, text] of [['select', 'ok căn đó'], ['ask_listing_info', 'căn đó có máy giặt không'], ['book', 'đặt lịch căn đó đi']] as const) {
    briefRepo.save('R1', {}); o.newSession(); await o.handleTurn({ text: PN_LIST });
    const r = await withNlu({ intent, goals: intent === 'book' ? ['book:ref'] : [], refs: [{ raw: 'căn đó' }] }).handleTurn({ text });
    expect(questionOf(r.blocks).id).toMatch(/^unclear_reference/); expect(cardsOf(r.blocks)).toEqual([]);
  }
});
test('"căn đó" is the listing in focus, or the only one on screen', async () => {
  await o.handleTurn({ text: PN_LIST });
  const second = listingsOf((await o.handleTurn({ text: 'căn thứ 2' })).blocks)[0].id;
  const that = () => withNlu({ intent: 'ask_listing_info', refs: [{ raw: 'căn hồi nãy' }] }).handleTurn({ text: 'căn hồi nãy có máy giặt không' });
  expect(listingsOf((await that()).blocks).map((l: any) => l.id)).toEqual([second]);
  briefRepo.save('R1', {}); o.newSession(); await o.handleTurn({ text: 'tìm căn Thủ Đức 2 phòng ngủ tối đa 8 triệu' });
  expect(listingsOf((await that()).blocks).map((l: any) => l.id)).toEqual(['L023']);
});

// ---- questions and their buttons come from what is really there ----
const labels = (q: any) => q.options.map((x: any) => x.label);
test('"10 hay 13 triệu" offers both amounts and the saved one; each button applies its amount', async () => {
  for (const [label, value] of [['10 triệu', 10e6], ['13 triệu', 13e6], ['Giữ 15 triệu', 15e6]] as const) {
    briefRepo.save('R1', {}); o.newSession(); await o.handleTurn({ text: SEARCH });
    const q = questionOf((await o.handleTurn({ text: 'mình phân vân ngân sách 10 hay 13 triệu' })).blocks);
    expect(labels(q)).toEqual(['10 triệu', '13 triệu', 'Giữ 15 triệu']); for (const a of ['10 triệu', '13 triệu', '15 triệu']) expect(q.text).toContain(a);
    await o.handleTurn({ quick_reply: { question_id: q.id, value: q.options.find((x: any) => x.label === label).value } });
    expect(briefRepo.load('R1').budget_max_vnd).toMatchObject({ value, status: 'confirmed' });
  }
});
test('"cuối tuần": only weekend days with a free slot are offered; none → says so and offers the other days', async () => {
  const weekend = async (list: string, id: string) => {
    briefRepo.save('R1', {}); o.newSession(); const at = listingsOf((await o.handleTurn({ text: list })).blocks).findIndex((l: any) => l.id === id);
    return withNlu({ intent: 'book', goals: ['book:ref'], refs: [{ raw: `căn ${at + 1}`, index: at }], patch: [{ key: 'viewing_date', raw: 'cuối tuần này', mode: 'explicit' }] }).handleTurn({ text: `đặt lịch xem căn ${at + 1} cuối tuần này` });
  };
  const one = await weekend(PN_LIST, 'L002'); // 19/12 (Saturday), 22/12
  expect(labels(questionOf(one.blocks))).toEqual(['T7 19/12 10:00', 'T7 19/12 16:00']); expect(cardsOf(one.blocks)).toEqual([]); expect(textOf(one.blocks)).toMatch(/L002 chỉ còn lịch trống T7 19\/12/);
  const two = await weekend('tìm căn Quận 7 2 phòng ngủ tối đa 12 triệu', 'L018'); // 19, 20, 27/12
  expect(labels(questionOf(two.blocks))).toEqual(['T7 19/12 10:00', 'CN 20/12 10:00']);
  const none = await weekend('tìm căn Gò Vấp 2 phòng ngủ tối đa 9 triệu nuôi chó', 'L024'); // 21, 22/12
  expect(textOf(none.blocks)).toMatch(/L024 không còn lịch trống cuối tuần này/); expect(labels(questionOf(none.blocks))).toEqual(['T2 21/12 09:00', 'T3 22/12 09:00']);
});
test('budget buttons are prices of the homes in the chosen area', async () => {
  const q = questionOf((await o.handleTurn({ text: 'tìm căn 2 phòng ngủ ở Gò Vấp' })).blocks);
  expect(q.id).toBe('missing_required:budget_max_vnd'); expect(labels(q)).toEqual(['8,5 triệu', '8,8 triệu', '8,9 triệu']);
});
test('among several missing criteria, the question that rules out most homes comes first', async () => {
  // Quận 3: one home with 1 bedroom, one with 2, at 8,5 and 11 million; Bình Thạnh: nearly all have 2 bedrooms.
  expect(questionOf((await o.handleTurn({ text: 'tìm nhà' })).blocks).id).toBe('missing_required:areas');
  expect(questionOf((await o.handleTurn({ text: 'tìm nhà ở Bình Thạnh' })).blocks).id).toBe('missing_required:budget_max_vnd');
  const same = data.listings.filter((l: any) => l.id === 'L020' || l.id === 'L011').map((l: any) => ({ ...l, price_vnd: 9e6 }));
  importDataset(svc, { listings: same }, 'append', { onReplace() {} }); briefRepo.save('R1', {}); o.newSession();
  expect(questionOf((await o.handleTurn({ text: 'tìm nhà ở Quận 3' })).blocks).id).toBe('missing_required:bedrooms');
});
test('an unnumbered listing that is not clear is not reported as missing', async () => {
  await o.handleTurn({ text: PN_LIST });
  const r = await withNlu({ intent: 'ask_listing_info', refs: [{ raw: 'căn đó' }] }).handleTurn({ text: 'căn đó có máy giặt không' });
  expect(textOf(r.blocks)).toMatch(/chưa rõ bạn nói căn nào/); expect(textOf(r.blocks)).not.toMatch(/Không tìm thấy/);
});

// ---- choosing a listing leads to a viewing; the free times are one tap away ----
const slotLabels = (q: any) => q.options.map((x: any) => x.label);
test('choosing a listing goes to booking even when the model adds a message goal; day and hour are asked in one tap', async () => {
  for (const goals of [['draft_message:ref'], ['select'], ['book:ref'], []]) {
    briefRepo.save('R1', {}); o.newSession(); await o.handleTurn({ text: 'tìm căn Gò Vấp 2 phòng ngủ tối đa 9 triệu' });
    await withNlu({ intent: 'ask_listing_info', refs: [{ raw: 'căn thứ 3', index: 2 }] }).handleTurn({ text: 'căn thứ 3 cho nuôi chó mèo k' });
    const r = await withNlu({ intent: 'select', goals, refs: [{ raw: 'căn này' }] }).handleTurn({ text: 'lấy căn này nha' });
    expect(cardsOf(r.blocks)).toEqual([]); expect(textOf(r.blocks)).toContain('L024');
    const q = questionOf(r.blocks); expect(slotLabels(q)).toEqual(['T2 21/12 09:00', 'T3 22/12 09:00']); expect(q.text).toMatch(/lúc nào/);
    const next = await o.handleTurn({ quick_reply: { question_id: q.id, value: q.options[1].value } });
    expect(cardsOf(next.blocks).map((c: any) => c.action)).toEqual(['book_viewing', 'send_message']);
    expect(bookCardOf(next.blocks).params).toMatchObject({ listing_id: 'L024', slot: '2026-12-22T09:00:00+07:00' });
  }
});
test('a message is drafted on its own only when a message is what the user asks for', async () => {
  await o.handleTurn({ text: PN_LIST }); await o.handleTurn({ text: 'căn thứ 2' });
  const r = await withNlu({ intent: 'draft_message', goals: ['draft_message:ref'], refs: [{ raw: 'căn này' }] }).handleTurn({ text: 'nhắn chủ căn này giúp mình' });
  expect(cardsOf(r.blocks).map((c: any) => c.action)).toEqual(['send_message']);
});
test('an hour said without a day narrows the free times offered', async () => {
  await o.handleTurn({ text: PN_LIST });
  const r = await withNlu({ intent: 'book', goals: ['book:ref'], refs: [{ raw: 'căn 1', index: 0 }], patch: [{ key: 'viewing_time', raw: '16h', mode: 'explicit' }] }).handleTurn({ text: 'đặt lịch căn 1 lúc 16h' });
  expect(slotLabels(questionOf(r.blocks))).toEqual(['CN 20/12 16:00']); // L006: 9h and 16h on Sunday, 18h30 on Monday
});
test('after a message is sent without a viewing, the free times are offered; one tap prepares the booking', async () => {
  await o.handleTurn({ text: 'tìm căn Gò Vấp 2 phòng ngủ tối đa 9 triệu nuôi chó' });
  await withNlu({ intent: 'draft_message', refs: [{ raw: 'căn này' }] }).handleTurn({ text: 'nhắn chủ căn này giúp mình' });
  const card = pendingMessage(); gate.execute(card.id, card.token);
  const blocks = o.confirmed(gate.get(card.id)!); const q = questionOf(blocks);
  expect(textOf(blocks)).toMatch(/Đã gửi tin nhắn/); expect(q.text).toMatch(/đặt lịch xem căn L024/); expect(slotLabels(q)).toEqual(['T2 21/12 09:00', 'T3 22/12 09:00']);
  const r = await o.handleTurn({ quick_reply: { question_id: q.id, value: q.options[0].value } });
  expect(bookCardOf(r.blocks).params).toMatchObject({ listing_id: 'L024', slot: '2026-12-21T09:00:00+07:00' });
});
test('nothing is offered after the message that goes with a booking, or when a viewing of that listing is already set', async () => {
  await o.handleTurn({ text: SAMPLE }); const book = pendingBooking(), msg = pendingMessage();
  gate.execute(book.id, book.token); expect(questionOf(o.confirmed(gate.get(book.id)!))).toBeUndefined();
  gate.execute(msg.id, msg.token); expect(questionOf(o.confirmed(gate.get(msg.id)!))).toBeUndefined();
  await withNlu({ intent: 'draft_message', refs: [{ raw: 'căn này' }] }).handleTurn({ text: 'nhắn chủ căn này thêm giúp mình' });
  const again = pendingMessage(); gate.execute(again.id, again.token); expect(questionOf(o.confirmed(gate.get(again.id)!))).toBeUndefined();
});

// ---- what depends on what: every action checks its conditions, whatever the model says ----
const LISTED = 'tìm căn 2 phòng ngủ ở Phú Nhuận tối đa 12 triệu nuôi mèo'; // L002 (19/12 10h 16h, 22/12 19h), L006
const act = (intent: NluOutput['intent'], more: Partial<NluOutput> = {}) => withNlu({ intent, ...more }).handleTurn({ text: 'làm giúp mình với nha' });
const bookFirst = async (confirm: boolean) => {
  await o.handleTurn({ text: LISTED }); const q = questionOf((await o.handleTurn({ text: 'căn thứ 1' })).blocks);
  await o.handleTurn({ quick_reply: { question_id: q.id, value: '2026-12-19T10:00:00+07:00' } });
  const [b, m] = [pendingBooking(), pendingMessage()]; if (confirm) expect(gate.execute(b.id, b.token).ok).toBe(true);
  return { b, m };
};
const rent = (id: string) => importDataset(svc, { listings: [{ ...data.listings.find((l: any) => l.id === id), status: 'rented' }] }, 'append', { onReplace() {} });
test('a message to an owner needs to know which listing; the answer continues with the message, not a booking', async () => {
  await o.handleTurn({ text: LISTED });
  const r = await act('draft_message', { goals: ['draft_message:best'] }); const q = questionOf(r.blocks);
  expect(q.id).toMatch(/^unclear_reference/); expect(cardsOf(r.blocks)).toEqual([]);
  const next = await o.handleTurn({ quick_reply: { question_id: q.id, value: 'L006' } });
  expect(cardsOf(next.blocks).map((c: any) => [c.action, c.params.listing_id])).toEqual([['send_message', 'L006']]);
});
test('asking for the message while its booking waits keeps both cards: the booking comes first', async () => {
  const { b, m } = await bookFirst(false);
  const r = await act('draft_message'); expect(cardsOf(r.blocks).map((c: any) => c.id)).toEqual([b.id, m.id]); expect(textOf(r.blocks)).toMatch(/xác nhận lịch trước/);
  expect(gate.execute(b.id, b.token).ok).toBe(true); expect(gate.execute(m.id, m.token).ok).toBe(true);
});
test('a message about a booked listing carries the time of the viewing; a second one says a first was sent', async () => {
  const { m } = await bookFirst(true);
  expect(cardsOf((await act('draft_message')).blocks).map((c: any) => c.id)).toEqual([m.id]); // still waiting: the same card
  gate.execute(m.id, m.token); const r = await act('draft_message');
  expect(cardsOf(r.blocks)[0].params.text).toContain('T7 19/12 10:00'); expect(textOf(r.blocks)).toMatch(/đã gửi tin/);
});
test('a message to another owner leaves the waiting booking alone', async () => {
  const { b } = await bookFirst(false);
  const r = await withNlu({ intent: 'draft_message', refs: [{ raw: 'căn hai', by: 'order', index: 1 }] }).handleTurn({ text: 'nhắn chủ căn hai giúp mình' });
  expect(cardsOf(r.blocks).map((c: any) => c.params.listing_id)).toEqual(['L006']); expect(pendingBooking()?.id).toBe(b.id);
});
test('choosing or booking a listing that already has a viewing says so; only a different time makes a new card', async () => {
  await bookFirst(true);
  for (const intent of ['select', 'book'] as const) {
    const r = await act(intent, { goals: intent === 'book' ? ['book:ref'] : [] });
    expect(textOf(r.blocks)).toMatch(/đã có lịch xem căn L002 lúc T7 19\/12 10:00/); expect(cardsOf(r.blocks)).toEqual([]); expect(textOf(r.blocks)).not.toMatch(/không có lịch trống/);
  }
  const same = await act('book', { patch: [{ key: 'viewing_date', raw: 'thứ 7', mode: 'explicit' }] }); expect(cardsOf(same.blocks)).toEqual([]);
  const other = await withNlu({ intent: 'book', patch: [{ key: 'viewing_date', raw: 'thứ 3', mode: 'explicit' }] }).handleTurn({ text: 'cho mình qua thứ 3 nha' });
  expect(bookCardOf(other.blocks).params.slot).toBe('2026-12-22T19:00:00+07:00'); expect(JSON.stringify(other.blocks)).toMatch(/đã xác nhận vẫn còn/);
});
test('a listing that is no longer for rent cannot be booked or written about', async () => {
  await o.handleTurn({ text: LISTED }); rent('L002');
  for (const intent of ['select', 'book', 'draft_message'] as const) {
    const r = await act(intent, { refs: [{ raw: 'nha', by: 'order', index: 0 }] }); expect(textOf(r.blocks)).toMatch(/L002 không còn cho thuê/); expect(cardsOf(r.blocks)).toEqual([]);
  }
});
test('distance and comparison need a list; with none, nothing arbitrary is listed', async () => {
  for (const goals of [['distance:landmark'], ['compare']]) {
    briefRepo.save('R1', {}); o.newSession();
    const r = await withNlu({ intent: 'compare', goals, places_raw: ['sân bay'] }).handleTurn({ text: 'tới sân bay xa không' });
    expect(textOf(r.blocks)).toMatch(/cần có danh sách căn/); expect(listingsOf(r.blocks)).toEqual([]);
  }
});
test('two viewings at the same hour: the time offered avoids it, and a clash the user asks for is pointed out', async () => {
  await bookFirst(true); // L002, Saturday 10:00
  await o.handleTurn({ text: 'tìm căn 2 phòng ngủ ở Bình Thạnh tối đa 12 triệu nuôi mèo' });
  const clash = await o.handleTurn({ text: 'đặt lịch căn L013 10h thứ 7 này' }); // L013: only 10:00 that day
  expect(bookCardOf(clash.blocks).params.listing_id).toBe('L013'); expect(JSON.stringify(clash.blocks)).toMatch(/trùng hoặc sát lịch xem căn L002/);
});
test('another day without a free slot: the confirmed viewing is said to remain', async () => {
  await bookFirst(true);
  const r = await withNlu({ intent: 'book', patch: [{ key: 'viewing_date', raw: 'chủ nhật', mode: 'explicit' }] }).handleTurn({ text: 'cho mình qua chủ nhật nha' });
  expect(questionOf(r.blocks).id).toBe('best_no_slot:L002'); expect(JSON.stringify(r.blocks)).toMatch(/T7 19\/12 10:00 đã xác nhận vẫn còn/);
});
test('booking another listing leaves the waiting message of a booked one alone; only one viewing waits at a time', async () => {
  const { m } = await bookFirst(true); // L002 booked, its message not sent yet
  const r = await withNlu({ intent: 'book', refs: [{ raw: 'căn hai', by: 'order', index: 1 }], patch: [{ key: 'viewing_date', raw: 'chủ nhật', mode: 'explicit' }] }).handleTurn({ text: 'đặt thêm căn hai chủ nhật nha' });
  expect(bookCardOf(r.blocks).params.listing_id).toBe('L006'); expect(gate.execute(m.id, m.token).ok).toBe(true);
  const again = await withNlu({ intent: 'book', refs: [{ raw: 'căn hai', by: 'order', index: 1 }], patch: [{ key: 'viewing_date', raw: 'thứ 2', mode: 'explicit' }] }).handleTurn({ text: 'thôi căn hai qua thứ 2 nha' });
  expect(gate.listPending().filter((c) => c.action === 'book_viewing')).toHaveLength(1); expect(gate.listPending().filter((c) => c.action === 'send_message')).toHaveLength(1);
  expect(bookCardOf(again.blocks).params.slot).toBe('2026-12-21T18:30:00+07:00');
});

// ---- found by replaying Gemini's own readings (nlu-eval and journeys of 23/12/2026) ----
test('"đặt lịch xem căn tốt nhất" said together with the criteria: search first, then both cards, even when the model names no search', async () => {
  const r = await withNlu({ intent: 'search', goals: ['book:best', 'draft_message:best'], patch: [
    { key: 'bedrooms', raw: '2 phòng ngủ', mode: 'inferred' }, { key: 'areas', raw: 'Phú Nhuận', value: ['Quận Phú Nhuận'], mode: 'explicit' },
    { key: 'budget_max_vnd', raw: 'dưới 12 triệu', plain: '12 triệu', mode: 'explicit' }, { key: 'pet', raw: 'nuôi được mèo', value: 'cat', mode: 'explicit' },
    { key: 'viewing_date', raw: 'thứ 7', plain: 'thứ 7', mode: 'explicit' }] as any,
  }).handleTurn({ text: 'Kiếm nhà 2 phòng ngủ Phú Nhuận dưới 12 triệu nuôi được mèo, đặt lịch xem căn tốt nhất thứ 7 và nhắn chủ nhà' });
  const ls = listingsOf(r.blocks);
  expect(ls.length).toBeGreaterThan(0); expect(ls.every((l: any) => l.area === 'Phú Nhuận')).toBe(true);
  const cards = cardsOf(r.blocks);
  expect(cards.map((c: any) => c.action)).toEqual(['book_viewing', 'send_message']);
  expect(cards[0].params.listing_id).toBe(ls[0].id); expect(cards[0].params.slot.startsWith('2026-12-19')).toBe(true);
  expect(textOf(r.blocks)).not.toMatch(/chưa rõ bạn nói căn nào/);
});
test('"đặt lịch căn tốt nhất" about the list on screen stays with that list: no new search', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id);
  const r = await withNlu({ intent: 'book', goals: ['book:best'], patch: [{ key: 'viewing_date', raw: 'thứ 7', mode: 'explicit' }] }).handleTurn({ text: 'đặt lịch xem căn tốt nhất thứ 7 nha' });
  expect(cardsOf(r.blocks)[0]?.params.listing_id).toBe(shown[0]);
});
test('"căn 1 với căn 3 căn nào ngon hơn": those two are compared', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id);
  const r = await withNlu({ intent: 'compare', goals: ['compare'], refs: [{ raw: 'căn 1', index: 0 }, { raw: 'căn 3', index: 2 }] }).handleTurn({ text: 'căn 1 với căn 3 căn nào ngon hơn' });
  const cmp = r.blocks.find((b) => b.type === 'comparison') as any;
  expect(cmp?.table.map((x: any) => x.id)).toEqual([shown[0], shown[2]]); expect(answerOf(r.blocks)).not.toBe('');
});
test('a place worded differently by the model and without data is said to be missing, not answered with the same list', async () => {
  await o.handleTurn({ text: SEARCH });
  const r = await withNlu({ intent: 'refine', goals: ['search', 'distance:trường Bách Khoa'], patch: [{ key: 'landmark', raw: 'trường Bách Khoa', mode: 'explicit' }], places_raw: ['trường Bách Khoa'] })
    .handleTurn({ text: 'con mình học Bách Khoa, tính giúp căn nào gần trường' });
  expect(textOf(r.blocks)).toBe('Chưa có dữ liệu địa điểm "trường Bách Khoa" nên chưa tính được quãng đường.');
  expect(listingsOf(r.blocks)).toEqual([]); // the old list is not shown again as if it answered
});

// ---- "CN còn lịch k?" and "cách X bao xa": labels of their own ----
const pick2 = async () => { await o.handleTurn({ text: SEARCH }); const r = await o.handleTurn({ text: 'lấy căn thứ 2' }); return listingsOf(r.blocks)[0].id as string; };
const aboutSunday = (r: { blocks: AssistantBlock[] }) => /CN 20\/12/.test(JSON.stringify(r.blocks)) || cardsOf(r.blocks).some((c: any) => String(c.params.slot).startsWith('2026-12-20'));
test('"CN còn lịch k?" while the app asks when to view: answered about Sunday for that listing, even when the model calls it a status question', async () => {
  const id = await pick2();
  const r = await withNlu({ intent: 'ask_status' }).handleTurn({ text: 'CN còn lịch k?' });
  expect(textOf(r.blocks)).not.toMatch(/chưa có lịch xem hay tin nhắn/);
  expect(aboutSunday(r)).toBe(true); expect(JSON.stringify(r.blocks)).toContain(id);
  expect(db.prepare('SELECT COUNT(*) n FROM bookings').get()).toEqual({ n: 0 });
});
test('ask_slots with a day: the same answer when the model labels it right', async () => {
  const id = await pick2();
  const r = await withNlu({ intent: 'ask_slots', patch: [{ key: 'viewing_date', raw: 'CN', mode: 'explicit' }] }).handleTurn({ text: 'CN còn lịch k?' });
  expect(aboutSunday(r)).toBe(true); expect(JSON.stringify(r.blocks)).toContain(id);
  expect(cardsOf(r.blocks)).toEqual([]); expect(briefRepo.load('R1').viewing_date).toBeUndefined(); // a question: the day asked about is not saved as the day wanted
});
test('ask_slots without a day lists the free slots of the listing in focus; a goal or home criterion next to the label is ignored', async () => {
  await pick2(); const before = briefRepo.load('R1');
  const r = await withNlu({ intent: 'ask_slots', goals: ['search', 'book:best'], patch: [{ key: 'bedrooms', raw: '3 phòng', mode: 'explicit' }] }).handleTurn({ text: 'căn này còn lịch nào vậy' });
  expect(questionOf(r.blocks)?.text).toMatch(/khung còn trống/); expect(questionOf(r.blocks).options.length).toBeGreaterThan(0);
  expect(briefRepo.load('R1').bedrooms).toEqual(before.bedrooms); expect(listingsOf(r.blocks).length).toBeLessThanOrEqual(1);
});
test('ask_slots with several listings shown and none chosen asks which one', async () => {
  await o.handleTurn({ text: SEARCH });
  expect(questionOf((await withNlu({ intent: 'ask_slots' }).handleTurn({ text: 'còn lịch xem không' })).blocks)?.id).toMatch(/^unclear_reference/);
});
test('a status question naming the day of a waiting viewing is still a status question', async () => {
  const [book] = cardsOf((await o.handleTurn({ text: SAMPLE })).blocks);
  const r = await withNlu({ intent: 'ask_status' }).handleTurn({ text: 'lịch thứ 7 xong chưa' });
  expect(textOf(r.blocks)).toContain(`Lịch xem ${book.params.listing_id} lúc T7 19/12`);
});
test('ask_distance about the listings on screen: distances by code, the same listings, no new search even if the model adds one', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id);
  for (const goals of [[], ['search']]) {
    const r = await withNlu({ intent: 'ask_distance', goals, places_raw: ['chợ Bà Chiểu'] }).handleTurn({ text: 'mấy căn này cách chợ Bà Chiểu bao xa' });
    expect(textOf(r.blocks)).toMatch(/^Quãng đường ước tính tới Chợ Bà Chiểu/);
    expect(listingsOf(r.blocks).map((l: any) => l.id).sort()).toEqual([...shown].sort());
  }
});
test('ask_distance with no place named and none remembered asks where to, naming places from the data', async () => {
  await o.handleTurn({ text: SEARCH });
  const r = await withNlu({ intent: 'ask_distance' }).handleTurn({ text: 'căn nào gần nhất vậy' });
  expect(textOf(r.blocks)).toMatch(/tới đâu/); for (const p of data.places.slice(0, 3)) expect(textOf(r.blocks)).toContain(p.name);
  expect(listingsOf(r.blocks)).toEqual([]);
});
test('ask_distance with no listings on screen says a list is needed first', async () => {
  const r = await withNlu({ intent: 'ask_distance', places_raw: ['quận 1'] }).handleTurn({ text: 'mấy căn đó cách quận 1 bao xa' });
  expect(textOf(r.blocks)).toMatch(/chưa có danh sách|Mình cần danh sách|danh sách căn/i);
});

test('asking which slots are free books nothing and keeps the waiting card; picking one of the slots offered moves the viewing', async () => {
  const [book] = cardsOf((await o.handleTurn({ text: SAMPLE })).blocks); const before = briefRepo.load('R1');
  const all = await withNlu({ intent: 'ask_slots' }).handleTurn({ text: 'căn đó còn lịch nào khác không' });
  const other = questionOf(all.blocks).options.map((x: any) => String(x.value)).find((v: string) => v.slice(0, 10) !== String(book.params.slot).slice(0, 10))!;
  expect(other).toMatch(/^\d{4}-\d\d-\d\dT/); expect(cardsOf(all.blocks)).toEqual([]);
  // the same question about that one day: only that day's slots, the listing and the day are named
  const [, mm, dd] = other.slice(0, 10).split('-');
  const r = await withNlu({ intent: 'ask_slots', patch: [{ key: 'viewing_date', raw: `${dd}/${mm}`, mode: 'explicit' }] }).handleTurn({ text: `ngày ${dd}/${mm} còn giờ nào` });
  const q = questionOf(r.blocks);
  expect(q.options.length).toBeGreaterThan(0); for (const x of q.options) expect(String(x.value).slice(0, 10)).toBe(other.slice(0, 10));
  expect(textOf(r.blocks)).toContain(String(book.params.listing_id)); expect(textOf(r.blocks)).toContain(`${dd}/${mm}`);
  expect(cardsOf(r.blocks)).toEqual([]); expect(gate.get(book.id)!.status).toBe('pending'); expect(briefRepo.load('R1').viewing_date).toEqual(before.viewing_date);
  const picked = await o.handleTurn({ quick_reply: { question_id: q.id, value: other } });
  expect(cardsOf(picked.blocks).find((c: any) => c.action === 'book_viewing')!.params).toMatchObject({ listing_id: book.params.listing_id, slot: other });
  expect(gate.get(book.id)!.status).not.toBe('pending');
});

// ---- a listing named by its owner, and a question asked of the whole list ----
test('the model is told the owners of the listings shown, in the order shown, and nothing else about them', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks);
  await withNlu({ intent: 'smalltalk' }).handleTurn({ text: 'căn của a Phúc có cho nuôi pet k' });
  const state = JSON.parse(modelSaw.reqs[0].user.replace(/^<data>|<\/data>$/g, '')).state;
  expect(state.owners).toEqual(shown.map((l: any) => l.contact.name.replace(/\s*\(.*?\)/g, '').trim()));
  expect(modelSaw.reqs[0].user).not.toMatch(/0\d{2}[\d*]{4,}|\+84/); for (const l of shown) expect(modelSaw.reqs[0].user).not.toContain(l.title);
});
test('a listing the model points at by its owner is answered directly, with or without the label, whatever position it wrote', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks);
  const at = shown.findIndex((l: any) => shown.filter((x: any) => l.contact.name === x.contact.name).length === 1);
  const given = shown[at].contact.name.split(' ').at(-1);
  for (const ref of [{ raw: `căn 2pn của a ${given}`, index: at }, { raw: `căn 2pn của a ${given}`, index: at + 1 }, { raw: `căn của a ${given}`, by: 'owner' as const, owner: given }]) {
    const r = await withNlu({ intent: 'ask_listing_info', refs: [ref] }).handleTurn({ text: `căn 2pn của a ${given} có cho nuôi pet k` });
    expect(textOf(r.blocks).startsWith(`${shown[at].id}: `)).toBe(true); expect(questionOf(r.blocks)).toBeUndefined();
  }
});
const PETS = /cho nuôi|không nhận thú cưng|chưa rõ chính sách thú cưng/;
test('"căn nào cho nuôi thú cưng nữa?" is answered for every listing shown, not for the one that is open', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id as string);
  await o.handleTurn({ text: 'căn thứ 2' });
  for (const goals of [['list'], []]) { // the model says so, or only the words do
    const r = await withNlu({ intent: 'ask_listing_info', goals }).handleTurn({ text: 'căn nào cho nuôi thú cưng nữa?' });
    const t = textOf(r.blocks);
    expect(t).toMatch(new RegExp(`^Trong ${shown.length} căn đang hiện: `)); expect(t).toMatch(PETS);
    for (const id of shown) expect(t).toContain(id);
    expect(cardsOf(r.blocks)).toEqual([]); expect(questionOf(r.blocks)).toBeUndefined();
  }
  expect(listingsOf((await o.handleTurn({ text: 'căn thứ 2' })).blocks)[0].id).toBe(shown[1]); // the list and its numbering are unchanged
});
test('a listing the message points at wins over a "list" goal the model adds', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id as string);
  await o.handleTurn({ text: 'căn thứ 2' });
  const that = await withNlu({ intent: 'ask_listing_info', goals: ['list'], refs: [{ raw: 'căn đó' }] }).handleTurn({ text: 'căn đó cho nuôi mèo không' });
  expect(textOf(that.blocks).startsWith(`${shown[1]}: `)).toBe(true);
  const third = await withNlu({ intent: 'ask_listing_info', goals: ['list'], refs: [{ raw: 'căn 3', index: 2 }] }).handleTurn({ text: 'căn 3 cho nuôi mèo không' });
  expect(textOf(third.blocks).startsWith(`${shown[2]}: `)).toBe(true);
});
test('two listings pointed at (same owner): the question is answered for both', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks);
  const twice = shown.filter((l: any) => shown.filter((x: any) => x.contact.name === l.contact.name).length === 2);
  const given = twice[0].contact.name.replace(/\s*\(.*?\)/g, '').trim().split(' ').at(-1);
  const r = await withNlu({ intent: 'ask_listing_info', refs: [{ raw: `căn của anh ${given}`, by: 'owner', owner: given }] }).handleTurn({ text: `mấy căn của anh ${given} có cho nuôi mèo không` });
  const t = textOf(r.blocks);
  expect(t).toMatch(/^Trong 2 căn/); expect(t).toContain(twice[0].id); expect(t).toContain(twice[1].id);
  for (const l of shown) if (!twice.includes(l)) expect(t).not.toContain(l.id);
});
test('asking for the owner\'s number: the model reads the topic, the reply says the number is hidden and what can be done', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id as string);
  await o.handleTurn({ text: 'lấy căn thứ 2' });
  const r = await withNlu({ intent: 'ask_listing_info', topic: 'contact', refs: [{ raw: 'a này', by: 'current' }] }).handleTurn({ text: 'xin sđt a này đi' });
  expect(textOf(r.blocks)).toMatch(new RegExp(`^${shown[1]}: .*đã được che.*đặt lịch xem.*soạn tin`)); expect(textOf(r.blocks)).not.toMatch(/phòng ngủ/);
  expect(listingsOf(r.blocks).map((l: any) => l.id)).toEqual([shown[1]]); expect(cardsOf(r.blocks)).toEqual([]);
});
test('the topic survives "which listing?": picking the listing answers about the owner\'s number', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id as string);
  const q = questionOf((await withNlu({ intent: 'ask_listing_info', topic: 'contact' }).handleTurn({ text: 'lấy sđt cho t với' })).blocks);
  const r = await o.handleTurn({ quick_reply: { question_id: q.id, value: shown[0] } });
  expect(textOf(r.blocks)).toMatch(new RegExp(`^${shown[0]}: .*đã được che`));
});
test('asked "which listing?" twice: the answer still goes to the question first asked', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id as string);
  await withNlu({ intent: 'ask_listing_info', refs: [{ raw: 'căn hồi sáng', by: 'other' }] }).handleTurn({ text: 'căn hồi sáng có cho nuôi pet k' });
  const again = await withNlu({ intent: 'ask_listing_info', refs: [{ raw: 'căn 2pn hồi sáng', by: 'other' }] }).handleTurn({ text: 'căn 2pn hồi sáng á' });
  const q = questionOf(again.blocks);
  const r = await o.handleTurn({ quick_reply: { question_id: q.id, value: shown[0] } });
  expect(textOf(r.blocks)).toMatch(new RegExp(`^${shown[0]}: (?:cho nuôi|không nhận thú cưng|chưa rõ chính sách thú cưng)[^,]*\\.$`));
});
test('asked "which listing?" twice with a new question in the second message: the new question is the one answered', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id as string);
  await withNlu({ intent: 'ask_listing_info', refs: [{ raw: 'căn hồi sáng', by: 'other' }] }).handleTurn({ text: 'căn hồi sáng có cho nuôi pet k' });
  const other = questionOf((await withNlu({ intent: 'ask_listing_info', refs: [{ raw: 'căn hồi sáng', by: 'other' }] }).handleTurn({ text: 'căn hồi sáng có chỗ để xe không' })).blocks);
  expect(textOf((await o.handleTurn({ quick_reply: { question_id: other.id, value: shown[0] } })).blocks)).toMatch(/chỗ để xe/);
});

// ---- how a listing is pointed at ----
const ownerOf = (l: any) => l.contact.name.replace(/\s*\(.*?\)/g, '').trim();
test('"lấy căn này đi" is the listing that is open, even when the model writes a position next to it', async () => {
  for (const ref of [{ raw: 'căn này', index: 1 }, { raw: 'căn này', by: 'current', index: 1 }, { raw: 'căn này', by: 'current' }] as const) {
    await o.newSession();
    const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id as string);
    await withNlu({ intent: 'ask_listing_info', refs: [{ raw: 'căn 1', by: 'order', index: 0 }] }).handleTurn({ text: 'căn 1 có chỗ để xe không' });
    const r = await withNlu({ intent: 'select', refs: [ref] }).handleTurn({ text: 'lấy căn này đi' });
    expect(listingsOf(r.blocks).map((l: any) => l.id)).toEqual([shown[0]]);
  }
});
test('a listing pointed at by its owner is answered alone, even when the model also says the whole list', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks);
  const solo = shown.findIndex((l: any) => shown.filter((x: any) => ownerOf(x) === ownerOf(l)).length === 1);
  const name = ownerOf(shown[solo]); const given = name.split(' ').at(-1)!;
  const text = `căn của a ${given} có cho nuôi pet k`;
  const r = await withNlu({ intent: 'ask_listing_info', goals: ['list'], refs: [{ raw: `căn của a ${given}`, by: 'owner', owner: name, index: (solo + 1) % shown.length }] }).handleTurn({ text });
  expect(textOf(r.blocks).startsWith(`${shown[solo].id}: `)).toBe(true); expect(questionOf(r.blocks)).toBeUndefined();
});
test('choosing "the listing of" an owner who has two on screen asks which of the two, and no others', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks);
  const twice = shown.filter((l: any) => shown.filter((x: any) => ownerOf(x) === ownerOf(l)).length === 2);
  expect(twice).toHaveLength(2);
  const name = ownerOf(twice[0]);
  const r = await withNlu({ intent: 'select', refs: [{ raw: `căn của ${name}`, by: 'owner', owner: name }] }).handleTurn({ text: `lấy căn của ${name}` });
  expect(questionOf(r.blocks).options.map((x: any) => x.value)).toEqual(twice.map((l: any) => l.id));
  expect(cardsOf(r.blocks)).toEqual([]);
  const picked = await o.handleTurn({ quick_reply: { question_id: questionOf(r.blocks).id, value: twice[1].id } });
  expect(listingsOf(picked.blocks).map((l: any) => l.id)).toEqual([twice[1].id]);
});
test('a listing described by its price is asked about, not taken for the one that is open', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id as string);
  await o.handleTurn({ text: 'căn thứ 2' });
  const r = await withNlu({ intent: 'ask_listing_info', refs: [{ raw: 'căn 7.5 tr', by: 'other' }] }).handleTurn({ text: 'căn 7.5 tr có cho nuôi pet k' });
  expect(questionOf(r.blocks).id).toMatch(/^unclear_reference/); expect(textOf(r.blocks)).not.toContain(`${shown[1]}:`);
});
test('an owner who is not on screen: the app asks which listing instead of answering for another', async () => {
  await o.handleTurn({ text: SEARCH });
  await o.handleTurn({ text: 'căn thứ 2' });
  const r = await withNlu({ intent: 'ask_listing_info', refs: [{ raw: 'căn của anh Zed', by: 'owner', owner: 'Anh Zed' }] }).handleTurn({ text: 'căn của anh Zed có cho nuôi mèo không' });
  expect(questionOf(r.blocks).id).toMatch(/^unclear_reference/);
});
test('"all the listings shown" from the model is the list question', async () => {
  const shown = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id as string);
  await o.handleTurn({ text: 'căn thứ 2' });
  const r = await withNlu({ intent: 'ask_listing_info', refs: [{ raw: 'mấy chỗ đó', by: 'all' }] }).handleTurn({ text: 'mấy chỗ đó có cho nuôi mèo không' });
  expect(textOf(r.blocks)).toMatch(new RegExp(`^Trong ${shown.length} căn đang hiện: `));
});

// ---- what the reading step concluded is kept for the log ----
test('each turn keeps what the model read and what code made of it; nothing that looks like a phone is stored', async () => {
  await o.handleTurn({ text: SEARCH });
  const o2 = withNlu({ intent: 'select', refs: [{ raw: 'căn này', index: 1 }, { raw: 'gọi 0901234567' }] });
  await o2.handleTurn({ text: 'lấy căn này đi gọi 0901234567' });
  const last = o2.readings.byTask(tel.ctx().task_id).at(-1) as any;
  expect(last.source).toBe('model'); expect(last.turn).toBe(tel.ctx().turn);
  expect(last.model.refs[0]).toMatchObject({ raw: 'căn này', index: 1 }); expect(last.final.refs).toEqual([{ raw: 'căn này' }]);
  expect(JSON.stringify(last)).not.toContain('0901234567');
  expect(o.readings.byTask(tel.ctx().task_id)[0].source).toBe('mock'); // no model configured: the mock responder read it
});

// ---- found in the real-model run of 24/12 (journeys replayed from its answers) ----
test('criteria and "đặt lịch xem căn <mã>" in one message: the criteria are saved and the card is for that listing, even when the model names no search', async () => {
  const r = await withNlu({ intent: 'book', goals: ['book:ref'], patch: [
    { key: 'areas', raw: 'Bình Thạnh', value: ['Bình Thạnh'], mode: 'explicit' }, { key: 'budget_max_vnd', raw: 'dưới 12 triệu', plain: '12 triệu', mode: 'explicit' },
    { key: 'bedrooms', raw: '2PN', mode: 'explicit' }, { key: 'pet', raw: 'nuôi mèo', value: 'cat', mode: 'explicit' }, { key: 'viewing_date', raw: 'thứ 7', mode: 'inferred' }] as any,
    refs: [{ raw: 'căn L012', index: 0 }],
  }).handleTurn({ text: '2PN Bình Thạnh dưới 12 triệu nuôi mèo, đặt lịch xem căn L012 thứ 7 giúp mình' });
  const cards = cardsOf(r.blocks);
  expect(cards.map((c: any) => c.action)).toContain('book_viewing');
  expect(cards[0].params.listing_id).toBe('L012'); expect(cards[0].params.slot.startsWith('2026-12-19')).toBe(true);
  expect(briefRepo.load('R1').areas).toMatchObject({ value: ['Bình Thạnh'] });
});
test('the menu "làm gì tiếp theo" is open and the message states its own action: the message is carried out, whatever option the model ticked', async () => {
  const ids = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id);
  expect(questionOf((await withNlu({ intent: 'unknown' }).handleTurn({ text: 'ờ thì sao cũng được nhỉ' })).blocks)?.id).toMatch(/^vague_intent/);
  const r = await withNlu({ intent: 'book', goals: ['book:ref'], refs: [{ raw: 'căn 2', by: 'order', index: 1 }], patch: [{ key: 'viewing_date', raw: 'thứ 7', mode: 'explicit' }], answer: 3 } as any)
    .handleTurn({ text: 'đặt lịch căn 2 vào thứ 7' });
  expect(textOf(r.blocks)).not.toMatch(/chưa rõ bạn nói căn nào/);
  const shown = [...cardsOf(r.blocks).map((c: any) => c.params.listing_id), ...listingsOf(r.blocks).map((l: any) => l.id)];
  expect(shown).toContain(ids[1]); expect(questionOf(r.blocks)?.id ?? '').not.toMatch(/^unclear_reference/);
});
test('a bare number that is none of the options is not the option the model ticked', async () => {
  await o.handleTurn({ text: 'tìm nhà ở Quận 3' });
  const before = briefRepo.load('R1').bedrooms;
  const r = await withNlu({ intent: 'unknown', answer: 2 } as any).handleTurn({ text: '12' });
  expect(briefRepo.load('R1').bedrooms).toEqual(before); // "12" does not say "2 phòng ngủ"
  expect(textOf(r.blocks)).not.toMatch(/tìm được \d+ căn/);
});
test('"căn nào gần nhất?" read as a comparison of every listing shown is carried out as one, not answered "chưa hiểu"', async () => {
  const ids = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id);
  const r = await withNlu({ intent: 'compare', goals: ['rank:0'], refs: [{ raw: 'căn nào', by: 'all' }] }).handleTurn({ text: 'căn nào gần nhất?' });
  const said = r.blocks.map((b: any) => b.text ?? '').join('\n');
  expect(said).not.toMatch(/chưa hiểu/); expect(said).toContain(ids[0]);
});
test('asked when to view, the user answers with a day and nothing else, and one offered slot falls on it: that slot is taken, even when the model calls it a question about slots', async () => {
  await o.handleTurn({ text: 'tìm căn Bình Thạnh 2 phòng ngủ tối đa 12 triệu' });
  const q = questionOf((await o.handleTurn({ text: 'lấy căn L007' })).blocks);
  const onSat = q.options.filter((x: any) => x.value.includes('2026-12-19'));
  expect(q.id).toMatch(/viewing/); expect(onSat).toHaveLength(1);
  const r = await withNlu({ intent: 'ask_slots', goals: ['ask_slots'], patch: [{ key: 'viewing_date', raw: 'thứ 7', plain: 'T7 19/12', mode: 'inferred' }] } as any).handleTurn({ text: 'thứ 7' });
  const cards = cardsOf(r.blocks);
  expect(cards.map((c: any) => c.action)).toContain('book_viewing');
  expect(cards[0].params).toMatchObject({ listing_id: 'L007', slot: onSat[0].value });
});
test('asked when to view, a question about a day is still a question: that day\'s slots, no card', async () => {
  await o.handleTurn({ text: 'tìm căn Bình Thạnh 2 phòng ngủ tối đa 12 triệu' });
  await o.handleTurn({ text: 'lấy căn L007' });
  const r = await withNlu({ intent: 'ask_slots', patch: [{ key: 'viewing_date', raw: 'thứ 7', mode: 'explicit' }] } as any).handleTurn({ text: 'thứ 7 còn giờ nào' });
  expect(cardsOf(r.blocks)).toEqual([]); expect(questionOf(r.blocks).options.map((x: any) => x.label)).toEqual(['T7 19/12 17:00']);
});
test('"gần chợ" is something a listing says about itself: asked as a distance, it is answered from the listings, not as a place without data', async () => {
  const ids = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id);
  const all = await withNlu({ intent: 'ask_distance', goals: ['distance:landmark'], places_raw: ['chợ'] }).handleTurn({ text: 'có căn nào gần chợ cho tiện không' });
  expect(textOf(all.blocks)).toMatch(/^Trong \d+ căn đang hiện: .*gần chợ/); expect(JSON.stringify(all.blocks)).not.toMatch(/Chưa có dữ liệu địa điểm/);
  const one = await withNlu({ intent: 'ask_distance', goals: ['distance:landmark'], refs: [{ raw: 'căn 2', by: 'order', index: 1 }], places_raw: ['chợ'] }).handleTurn({ text: 'căn 2 gần chợ không ạ' });
  expect(textOf(one.blocks)).toMatch(new RegExp(`^${ids[1]}: .*gần chợ`)); expect(JSON.stringify(one.blocks)).not.toMatch(/Chưa có dữ liệu địa điểm/);
  // a named market is a place: with no data for it, that is still said
  const named = await withNlu({ intent: 'ask_distance', goals: ['distance:landmark'], places_raw: ['chợ Hạnh Thông Tây'] }).handleTurn({ text: 'mấy căn này cách chợ Hạnh Thông Tây bao xa' });
  expect(JSON.stringify(named.blocks)).toMatch(/Chưa có dữ liệu địa điểm/);
});
test('a status question with nothing booked, waiting or sent: said so, and the listings that still match are shown', async () => {
  await o.handleTurn({ text: SEARCH });
  const r = await withNlu({ intent: 'ask_status' }).handleTurn({ text: 'mấy căn hôm trước còn không' });
  expect(textOf(r.blocks)).toMatch(/^Bạn chưa có lịch xem hay tin nhắn nào\. Mình tìm được \d+ căn/); expect(listingsOf(r.blocks).length).toBeGreaterThan(0);
});
test('small talk from someone whose criteria are saved also says what is remembered', async () => {
  await o.handleTurn({ text: SEARCH });
  const r = await withNlu({ intent: 'smalltalk' }).handleTurn({ text: 'bạn còn nhớ mình cần gì không' });
  expect(textOf(r.blocks)).toMatch(/^Mình là trợ lý tìm nhà thuê của GoFind\./); expect(textOf(r.blocks)).toMatch(/Tiêu chí đang dùng: .*Bình Thạnh.*15 triệu/);
});
test('"thôi giữ như cũ" after a change: the "Dùng lại …" button is an option the model can pick, and the old value is back', async () => {
  await o.handleTurn({ text: SEARCH });
  const changed = await o.handleTurn({ text: 'giá dưới 13tr đi' });
  const asked = questionOf(changed.blocks)?.options.length ?? 0;
  const r = await withNlu({ intent: 'refine', answer: asked + 1 }).handleTurn({ text: 'thôi giữ như cũ' });
  const sent = JSON.parse(modelSaw.reqs.filter((x) => x.agent === 'nlu').at(-1)!.user.replace(/^<data>|<\/data>$/g, ''));
  expect(sent.options.at(-1)).toBe(`${asked + 1}. Dùng lại 15 triệu`);
  expect(briefRepo.load('R1').budget_max_vnd).toMatchObject({ value: 15e6 }); expect(listingsOf(r.blocks).length).toBeGreaterThan(0);
});
test('a message that states something of its own is not a click on "Dùng lại …", whatever number the model adds', async () => {
  await o.handleTurn({ text: SEARCH });
  const asked = questionOf((await o.handleTurn({ text: 'giá dưới 13tr đi' })).blocks)?.options.length ?? 0;
  await withNlu({ intent: 'refine', answer: asked + 1, patch: [{ key: 'bedrooms', raw: '1 phòng ngủ', mode: 'explicit' }] }).handleTurn({ text: '1 phòng ngủ thôi' });
  expect(briefRepo.load('R1').budget_max_vnd).toMatchObject({ value: 13e6 }); expect(briefRepo.load('R1').bedrooms).toMatchObject({ value: 1 });
});
const bookingsCount = () => (db.prepare('SELECT COUNT(*) n FROM bookings').get() as any).n;
test('asked to cancel a confirmed viewing: said plainly that it cannot be cancelled here; the viewing is named and kept, no card', async () => {
  const [book] = cardsOf((await o.handleTurn({ text: SAMPLE })).blocks); expect(gate.execute(book.id, book.token).ok).toBe(true);
  const r = await withNlu({ intent: 'cancel' }).handleTurn({ text: 'mình bận rồi, hủy lịch đó giúp mình' });
  expect(textOf(r.blocks)).toMatch(/chưa hỗ trợ huỷ lịch đã xác nhận/); expect(textOf(r.blocks)).toContain(String(book.params.listing_id));
  expect(cardsOf(r.blocks)).toEqual([]); expect(bookingsCount()).toBe(1);
  // the same when the model files it under another label with a goal of its own making
  const again = await withNlu({ intent: 'edit_brief', goals: ['cancel_booking'] }).handleTurn({ text: 'hủy lịch đó giúp mình' });
  expect(textOf(again.blocks)).toMatch(/chưa hỗ trợ huỷ lịch đã xác nhận/); expect(bookingsCount()).toBe(1);
});
test('asked to cancel a viewing that still waits for confirmation: the card is dropped and nothing was booked', async () => {
  const [book] = cardsOf((await o.handleTurn({ text: SAMPLE })).blocks);
  const r = await withNlu({ intent: 'cancel', patch: [{ key: 'viewing_date', raw: 'thứ 7', mode: 'explicit' }] }).handleTurn({ text: 'thôi hủy lịch thứ 7 đi' });
  expect(textOf(r.blocks)).toMatch(/^Đã bỏ thẻ đặt lịch xem/); expect(textOf(r.blocks)).toContain(String(book.params.listing_id));
  expect(gate.execute(book.id, book.token)).toEqual({ ok: false, reason: 'cancelled' }); expect(bookingsCount()).toBe(0); expect(cardsOf(r.blocks)).toEqual([]);
});
test('asked to cancel with nothing booked or waiting: said so, nothing else happens', async () => {
  await o.handleTurn({ text: SEARCH }); const before = briefRepo.load('R1');
  const r = await withNlu({ intent: 'cancel' }).handleTurn({ text: 'hủy lịch giúp mình' });
  expect(textOf(r.blocks)).toBe('Bạn chưa có lịch xem nào để huỷ.'); expect(briefRepo.load('R1')).toEqual(before);
});
test('"căn này cách q1 bn km" with a listing in view: the model says it points at that one, so only that one is measured', async () => {
  const ids = listingsOf((await o.handleTurn({ text: SEARCH })).blocks).map((l: any) => l.id as string);
  await o.handleTurn({ text: 'lấy căn thứ 2' });
  const r = await withNlu({ intent: 'ask_distance', goals: ['distance:landmark'], refs: [{ raw: 'căn này', by: 'current' }], places_raw: ['Q1'] }).handleTurn({ text: 'căn này cách q1 bn km á' });
  expect(textOf(r.blocks)).toMatch(new RegExp(`^Quãng đường ước tính tới Chợ Bến Thành: ${ids[1]} ≈ [\\d,]+ km\\.$`));
  for (const other of ids.filter((x: string) => x !== ids[1])) expect(textOf(r.blocks)).not.toContain(other);
  // no listing pointed at: every listing shown is still measured
  const all = await withNlu({ intent: 'ask_distance', goals: ['distance:landmark'], places_raw: ['Q1'] }).handleTurn({ text: 'mấy căn này cách q1 bao xa' });
  for (const id of ids) expect(textOf(all.blocks)).toContain(id);
});
test('up to ten matching listings are all shown; beyond ten the reply shows the ten best and says so', async () => {
  const many = await o.handleTurn({ text: 'tìm căn Bình Thạnh hoặc Phú Nhuận hoặc Gò Vấp tối đa 30 triệu' });
  const m = Number(/(\d+) căn/.exec(textOf(many.blocks))?.[1]); expect(m).toBeGreaterThan(10);
  expect(listingsOf(many.blocks)).toHaveLength(10); expect(textOf(many.blocks)).toContain('Đây là 10 căn xếp hạng cao nhất.');
  const some = await o.handleTurn({ text: 'tìm căn 2 phòng ngủ dưới 20 triệu ở Bình Thạnh, Thủ Đức' });
  const n = Number(/tìm được (\d+) căn/.exec(textOf(some.blocks))?.[1]); expect(n).toBeGreaterThan(5); expect(n).toBeLessThanOrEqual(10);
  expect(listingsOf(some.blocks)).toHaveLength(n); expect(textOf(some.blocks)).not.toMatch(/xếp hạng cao nhất/);
});
test('a comparison of everything on screen covers the five best and says so; listings pointed at are compared as asked', async () => {
  const shown = listingsOf((await o.handleTurn({ text: 'tìm căn 2 phòng ngủ dưới 20 triệu ở Bình Thạnh, Thủ Đức' })).blocks).map((l: any) => l.id as string);
  expect(shown.length).toBeGreaterThan(5);
  const r = await withNlu({ intent: 'compare', goals: ['compare'] }).handleTurn({ text: 'so sánh mấy căn này giúp mình' });
  const sent = JSON.parse(modelSaw.reqs.filter((q) => q.agent === 'composer').at(-1)!.user.replace(/^<data>|<\/data>$/g, ''));
  expect(sent.top.map((c: any) => c.id)).toEqual(shown.slice(0, 5));
  expect((r.blocks.find((b) => b.type === 'comparison') as any).table).toHaveLength(5);
  expect(textOf(r.blocks)).toBe(`So sánh 5 căn xếp hạng cao nhất trong ${shown.length} căn đang hiện.`);
  const refs = [2, 6, 7].map((k) => ({ raw: `căn ${k}`, index: k - 1 })); // beyond the five best: taken as pointed at
  const three = await withNlu({ intent: 'compare', goals: ['compare'], refs }).handleTurn({ text: 'so sánh căn 2, căn 6, căn 7' });
  expect(textOf(three.blocks)).not.toMatch(/xếp hạng cao nhất/);
  const asked = JSON.parse(modelSaw.reqs.filter((q) => q.agent === 'composer').at(-1)!.user.replace(/^<data>|<\/data>$/g, ''));
  expect(asked.top.map((c: any) => c.id)).toEqual([shown[1], shown[5], shown[6]]);
});
