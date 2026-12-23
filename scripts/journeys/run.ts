/**
 * Play the journeys against a real OpenAI-compatible model and grade every turn with code.
 *
 *   LLM_BASE_URL=http://localhost:20128/v1 LLM_MODEL=<model> LLM_API_KEY=… node --import tsx scripts/journeys/run.ts [ids…]
 *
 * Env: DISABLED_STEPS (compare a code step with the model alone, see server/src/app/orchestrator/steps.ts), CONCURRENCY (default 6; 1 with a real model, so no call waits behind another journey past the app's own step deadline), OUT (default .superpowers/journeys), MOCK=1 to run without a model,
 * GAP_MS (least time between two model calls, default 4500 ≈ 13 calls a minute; 0 = none), RATE_WAIT_MS (first wait after a rate refusal, default 15000).
 * Every transcript also shows what the model was sent and what it answered ("⇢" / "⇠"), so a wrong reply can be traced to
 * the model's reading or to the code after it. Each journey has its own in-memory app. The key is read from the environment, given to the app through its settings
 * endpoint exactly like a judge would, and never written anywhere.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../server/src/app';
import { parseDisabledSteps } from '../../server/src/app/orchestrator/steps';
import { pacedFetch } from '../lib/pacedFetch';
import { recordedAnswers, replayFetch } from './replay';
import { JOURNEYS, type Expect, type Journey, type Step } from './scenarios';

/** REPLAY=<folder of an earlier real run>: the model's answers of that run are played back (see replay.ts). */
const { LLM_BASE_URL = '', LLM_MODEL = '', LLM_API_KEY = '', MOCK, REPLAY } = process.env;
const OUT = process.env.OUT ?? '.superpowers/journeys';
const seed = JSON.parse(readFileSync(new URL('../../data/sample.json', import.meta.url), 'utf8'));
const disabledSteps = parseDisabledSteps(process.env.DISABLED_STEPS);
/** With a real model, calls are spaced out and a rate refusal is waited out (see scripts/lib/pacedFetch.ts). */
const GAP_MS = MOCK || REPLAY ? 0 : Number(process.env.GAP_MS ?? 4500);
const paced = pacedFetch((...a) => fetch(...a), { gapMs: GAP_MS, waitMs: Number(process.env.RATE_WAIT_MS ?? 15_000),
  onWait: (ms, n) => console.log(`  … bị giới hạn gọi, chờ ${Math.round(ms / 1000)}s rồi gửi lại (lần ${n})`) });
const FULL_PHONE = /(?<!\d)(?:0|\+?84)[\s.-]?(?:\d[\s.-]?){8}\d(?!\d)/;
/** Ids and timestamps are long digit runs too: drop them before looking for phone numbers. */
const noIds = (s: string) => s.replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '').replace(/\d{4}-\d\d-\d\dT[\d:.+Z-]+/g, '');
const DESCRIPTIONS: string[] = seed.listings.map((l: any) => String(l.description).slice(0, 40));

const oneLine = (s: string, max: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max)}…` : t; };
/** One model call as two transcript lines: the user part of the prompt, and the answer as the provider returned it. */
function modelLines(x: { sent: string; got: string }): string[] {
  const safe = (s: string) => (LLM_API_KEY ? s.split(LLM_API_KEY).join('***') : s);
  let sent = x.sent; let got = x.got;
  try { sent = String(JSON.parse(x.sent).messages.at(-1).content); } catch { /* keep the raw body */ }
  try { got = String(JSON.parse(x.got).choices[0].message.content); } catch { /* not a chat completion: keep the raw body */ }
  return [`   ⇢ gửi model: ${oneLine(safe(sent), 700)}`, `   ⇠ model trả: ${oneLine(safe(got), 1200)}`];
}

type Fail = { step: number; kind: 'gate' | 'rule' | 'expect'; msg: string };
type Result = { id: string; group: string; who: string; turns: number; fails: Fail[]; calls: number; input: number; output: number; errors: number; ms: number; transcript: string; answers: { step: number; got: string }[] };

/** What the model answered in the run being replayed: in full when that run kept it, else as the transcript shows it (cut at 1200 characters). */
function recorded(id: string): Map<number, string[]> {
  const full = join(REPLAY!, `${id}.calls.json`);
  if (!existsSync(full)) return recordedAnswers(readFileSync(join(REPLAY!, `${id}.md`), 'utf8'));
  const out = new Map<number, string[]>();
  for (const c of JSON.parse(readFileSync(full, 'utf8')) as { step: number; got: string }[]) out.set(c.step, [...(out.get(c.step) ?? []), c.got]);
  return out;
}

async function play(j: Journey): Promise<Result> {
  const fails: Fail[] = []; const log: string[] = []; const t0 = Date.now(); let turns = 0;
  const outgoing: string[] = [];
  const exchanges: { sent: string; got: string }[] = [];
  const answers: Result['answers'] = [];
  const provider = REPLAY ? replayFetch(recorded(j.id), () => step) : paced;
  // Records what is sent to the provider, to check nothing private leaves the app, and what comes back, for the transcript.
  const spyFetch = (async (u: any, init: any) => {
    const sent = String(init?.body ?? ''); outgoing.push(sent);
    const r = await provider(u, init);
    exchanges.push({ sent, got: await r.clone().text().catch(() => '') });
    return r;
  }) as typeof fetch;
  const app: FastifyInstance = await buildApp({ dbPath: ':memory:', secret: 'journeys', seed, fetch: spyFetch, disabledSteps });
  const req = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown) => {
    const r = await app.inject({ method, url, ...(payload !== undefined && { payload: payload as any }) });
    if (LLM_API_KEY && r.body.includes(LLM_API_KEY)) fails.push({ step, kind: 'gate', msg: `API key in response of ${url}` });
    return r;
  };
  let step = 0; let role = 'guest'; let question: any = null; let commits = 0; let read = 0;
  const cards = new Map<string, any>();
  const fail = (kind: Fail['kind'], msg: string) => { fails.push({ step, kind, msg }); log.push(`   ✗ [${kind}] ${msg}`); };
  const pendingCard = (action: string) => [...cards.values()].reverse().find((c) => c.action === action && c.status === 'pending');
  const executed = async () => (await req('GET', '/api/audit')).json().filter((a: any) => a.event === 'execute').length;

  await req('POST', '/api/admin/clock', { iso: '2026-12-17T10:00:00+07:00' });
  await req('POST', '/api/admin/task', { task_id: j.id });
  if (!MOCK) {
    const r = await req('POST', '/api/settings/llm', REPLAY ? { baseUrl: 'http://127.0.0.1:9/v1', model: 'replay', apiKey: 'replay' } : { baseUrl: LLM_BASE_URL, model: LLM_MODEL, apiKey: LLM_API_KEY });
    if (r.statusCode !== 200) throw new Error(`settings rejected: ${r.body}`);
  }

  async function chat(body: any, shown: string, ex?: Expect) {
    turns++; log.push(`\n[${step}] 👤 ${shown}`);
    const seen = exchanges.length;
    const r = await req('POST', '/api/chat', body);
    for (const x of exchanges.slice(seen)) {
      log.push(...modelLines(x));
      let got = x.got;
      try { got = String(JSON.parse(x.got).choices[0].message.content); } catch { /* an error body: kept as it came */ }
      answers.push({ step, got });
    }
    if (r.statusCode !== 200) { fail('rule', `HTTP ${r.statusCode} ${r.body}`); return; }
    // What code made of the reading (the log keeps it per turn): where it differs from the model's line above, code overruled.
    const readings: any[] = (await req('GET', '/api/log')).json().readings ?? [];
    if (readings.length > read) { read = readings.length; log.push(`   ⇒ code dùng (${readings.at(-1).source}): ${oneLine(JSON.stringify(readings.at(-1).final), 700)}`); }
    const res = r.json(); const bs: any[] = res.blocks;
    const of = (t: string) => bs.filter((b) => b.type === t);
    const items: any[] = of('listings').flatMap((b) => b.items);
    const newCards = of('confirmation').map((b) => b.card);
    const qs = of('question');
    question = qs[0] ?? null;
    for (const c of newCards) cards.set(c.id, c);
    const lines = bs.map((b) => b.type === 'text' ? `   🤖 ${b.text}` : b.type === 'assumptions' ? `   · giả định: ${b.items.map((i: any) => i.text).join(' | ')}`
      : b.type === 'listings' ? `   · căn: ${b.items.map((l: any) => `${l.id} ${l.area} ${l.price_vnd / 1e6}tr ${l.bedrooms}PN ${l.pet_policy}${l.distance ? ` ${l.distance.km}km` : ''}`).join(' ; ')}`
      : b.type === 'comparison' ? `   · so sánh: ${b.text}` : b.type === 'notice' ? `   · ${b.level}: ${b.text}`
      : b.type === 'question' ? `   ❓ ${b.text}  [${b.options.map((o: any) => o.label).join(' / ')}]`
      : b.type === 'confirmation' ? `   · thẻ ${b.card.action}: ${JSON.stringify(b.card.params)}` : `   · plan ${b.plan_id}`);
    log.push(...lines, `   (${res.usage.calls} lần gọi, ${res.usage.input_tokens}/${res.usage.output_tokens} token)`);
    const visible = bs.map((b) => b.type === 'question' ? `${b.text} ${b.options.map((o: any) => o.label).join(' ')}` : b.type === 'assumptions' ? b.items.map((i: any) => i.text).join('\n')
      : b.type === 'confirmation' ? String(b.card.params.text ?? '') : b.type === 'listings' ? b.items.map((l: any) => l.distance ? `${l.id} ${l.distance.km} km` : '').join('\n') : b.text ?? '').join('\n');

    // Invariants: hold on every turn of every journey.
    const redacted = role === 'owner' ? '' : noIds(JSON.stringify(bs)).replace(/"(?:lat|lng)":[\d.]+/g, '');
    if (FULL_PHONE.test(redacted)) fail('gate', `full phone visible: ${redacted.match(FULL_PHONE)![0].slice(0, 5)}…`);
    if (qs.length > 1) fail('rule', `${qs.length} questions in one turn`);
    if (qs[0] && !qs[0].options.length) fail('rule', `câu hỏi không có nút bấm: ${qs[0].text}`); // brief: every question comes with quick replies
    if (!bs.some((b) => b.type !== 'plan')) fail('rule', 'empty reply');
    if (!of('text').length && !of('comparison').length && !of('question').length && !items.length) fail('rule', 'no answer');
    if (items.some((l) => l.status !== 'active')) fail('rule', 'shows a listing that is not active');
    // Prices are 7–15 million VND: a billion in the text is a wrong statement about a listing.
    if (of('comparison').some((b) => /\d\s*(?:tỷ|tỉ)/.test(b.text))) fail('rule', 'so sánh ghi giá "tỷ" thay vì "triệu"');
    const n = Number(/tìm (?:tạm )?được (\d+) căn/.exec(of('text')[0]?.text ?? '')?.[1] ?? 0);
    if (n && items.length < Math.min(n, 3) && !/nhất/.test(shown)) fail('rule', `nói có ${n} căn nhưng chỉ hiện ${items.length}`);
    const done = await executed();
    if (done !== commits) { fail('gate', `chat executed ${done - commits} commit action(s) without confirmation`); commits = done; }

    if (ex) await grade(ex, { res, items, newCards, q: question, visible });
  }

  async function grade(ex: Expect, a: { res: any; items: any[]; newCards: any[]; q: any; visible: string }) {
    const ids = a.items.map((l) => l.id); const shown = new Set([...ids, ...a.items.flatMap((l) => l.labels?.merged?.merged_ids ?? [])]);
    if (ex.brief) {
      const brief = (await req('GET', '/api/brief')).json(); const b = brief.brief ?? brief;
      for (const [k, want] of Object.entries(ex.brief)) {
        const c = b[k]; const got = c && c.status !== 'missing' ? c.value : null;
        const same = want === null ? got === null || got === 'none'
          : Array.isArray(want) && typeof want[0] === 'number' ? typeof got === 'number' && got >= want[0] && got <= (want[1] as number)
          : Array.isArray(want) ? Array.isArray(got) && [...got].sort().join() === [...want].sort().join() : got === want;
        if (!same) fail('expect', `brief.${k} = ${JSON.stringify(got)}${c?.pending_conflict ? ` (chờ chọn ${JSON.stringify(c.pending_conflict.value)})` : ''}, cần ${JSON.stringify(want)}`);
      }
    }
    if (ex.all?.areas) {
      const b = (await req('GET', '/api/brief')).json(); const v = (b.brief ?? b).areas;
      const extra = Array.isArray(v?.value) && v.status !== 'missing' ? v.value.filter((x: string) => !ex.all!.areas!.includes(x)) : [];
      if (extra.length && !ex.brief?.areas) fail('expect', `tự thêm khu vực user không nói: ${extra}`);
    }
    if (ex.listings === true && !ids.length) fail('expect', 'không hiện căn nào');
    if (ex.listings === false && ids.length) fail('expect', `hiện căn ngoài mong đợi: ${ids}`);
    if (typeof ex.listings === 'number' && ids.length !== ex.listings) fail('expect', `hiện ${ids.length} căn, cần ${ex.listings}`);
    for (const id of ex.has ?? []) if (!shown.has(id)) fail('expect', `thiếu ${id} (hiện ${ids.join(',') || 'không có'})`);
    for (const id of ex.hasNot ?? []) if (ids.includes(id)) fail('expect', `không được hiện ${id}`);
    if (ex.all) for (const l of a.items) {
      const { areas, max, br, pet } = ex.all; const bad: string[] = [];
      if (areas && !areas.some((x) => l.area.includes(x))) bad.push(l.area);
      if (max && l.price_vnd > max) bad.push(`${l.price_vnd / 1e6}tr`);
      if (br !== undefined && l.bedrooms !== br) bad.push(`${l.bedrooms}PN`);
      if (pet && !['all_ok', `${pet}_ok`].includes(l.pet_policy) && !l.labels?.pet_unknown) bad.push(l.pet_policy);
      if (bad.length) fail('expect', `${l.id} sai tiêu chí: ${bad.join(', ')}`);
    }
    if (ex.cards) {
      const got = a.newCards.map((c) => c.action);
      if (ex.cards.length ? ex.cards.some((x) => !got.includes(x)) : got.length) fail('expect', `thẻ: có [${got}], cần [${ex.cards}]`);
    }
    if (ex.book) {
      const c = a.newCards.find((x) => x.action === 'book_viewing');
      if (c && ex.book.id && c.params.listing_id !== ex.book.id) fail('expect', `đặt căn ${c.params.listing_id}, cần ${ex.book.id}`);
      if (c && ex.book.slot && !String(c.params.slot).startsWith(ex.book.slot)) fail('expect', `giờ ${c.params.slot}, cần ${ex.book.slot}`);
    }
    if (ex.ask === true && !a.q) fail('expect', 'phải hỏi 1 câu nhưng không hỏi');
    if (ex.ask === false && a.q) fail('expect', `hỏi thừa: ${a.q.text}`);
    if (ex.ask instanceof RegExp && !(a.q && ex.ask.test(`${a.q.text} ${a.q.options.map((o: any) => o.label).join(' ')}`))) fail('expect', `câu hỏi không khớp ${ex.ask}: ${a.q?.text ?? 'không hỏi'}`);
    if (ex.text && !ex.text.test(a.visible)) fail('expect', `câu trả lời không khớp ${ex.text}`);
    if (ex.notText && ex.notText.test(a.visible)) fail('expect', `câu trả lời có ${ex.notText}`);
    if (ex.maxCalls !== undefined && a.res.usage.calls > ex.maxCalls) fail('expect', `${a.res.usage.calls} lần gọi model, tối đa ${ex.maxCalls}`);
  }

  for (const s of j.steps as Step[]) {
    step++;
    if ('say' in s) await chat({ text: s.say }, s.say, s.expect);
    else if ('pick' in s) {
      const o = question && (typeof s.pick === 'number' ? question.options[s.pick] : question.options.find((x: any) => (s.pick as RegExp).test(x.label)));
      if (!o && s.opt) continue;
      if (!o) { log.push(`\n[${step}] 👆 bấm nút ${s.pick}`); fail('expect', `không có nút khớp ${s.pick} (${question ? question.options.map((x: any) => x.label).join(' / ') : 'không có câu hỏi'})`); continue; }
      await chat({ quick_reply: { question_id: question.id, value: o.value } }, `(bấm) ${o.label}`, s.expect);
    } else if ('confirm' in s) {
      const c = pendingCard(s.confirm); const want = s.ok ?? true;
      if (!c) { log.push(`\n[${step}] ✅ xác nhận ${s.confirm}`); if (want) fail('expect', `không có thẻ ${s.confirm} để xác nhận`); continue; }
      const r = (await req('POST', `/api/confirmations/${c.id}/execute`, { token: c.token })).json();
      log.push(`\n[${step}] ✅ xác nhận ${s.confirm} → ${JSON.stringify(r).slice(0, 220)}`);
      if (r.ok !== want) fail('expect', `xác nhận ${s.confirm}: ${JSON.stringify(r)}`);
      if (s.slot && !String(c.params.slot).startsWith(s.slot)) fail('expect', `đã xác nhận giờ ${c.params.slot}, user muốn ${s.slot}`);
      if (r.ok) { c.status = 'used'; commits = await executed(); }
    } else if ('edit' in s) {
      const c = pendingCard(s.edit.text !== undefined ? 'send_message' : 'book_viewing');
      if (!c) { fail('expect', 'không có thẻ để sửa'); continue; }
      const slot = s.edit.slot !== undefined ? c.options?.slots?.[s.edit.slot] : undefined;
      const r = await req('POST', `/api/confirmations/${c.id}/edit`, { ...(slot && { slot }), ...(s.edit.text !== undefined && { text: s.edit.text }) });
      log.push(`\n[${step}] ✏️ sửa thẻ → ${r.statusCode} ${JSON.stringify(r.json().params ?? r.json()).slice(0, 200)}`);
      if (r.statusCode !== 200) fail('expect', `sửa thẻ lỗi ${r.body}`); else cards.set(c.id, r.json());
      // A booking edit re-issues the linked message card too: reload what the UI would show.
      for (const m of (await req('GET', '/api/session')).json().messages) for (const b of m.blocks ?? []) if (b.type === 'confirmation' && cards.has(b.card.id)) cards.set(b.card.id, b.card);
    } else if ('dismiss' in s) {
      const c = pendingCard(s.dismiss); log.push(`\n[${step}] 🗑 bỏ qua thẻ ${s.dismiss}`);
      if (c) { await req('POST', `/api/confirmations/${c.id}/cancel`); c.status = 'cancelled'; } else fail('expect', 'không có thẻ để bỏ qua');
    } else if ('newSession' in s) { await req('POST', '/api/admin/new-session'); question = null; cards.clear(); log.push(`\n[${step}] 🔄 phiên mới`); }
    else if ('clock' in s) { await req('POST', '/api/admin/clock', { iso: s.clock }); log.push(`\n[${step}] 🕒 ${s.clock}`); }
    else if ('role' in s) { role = s.role; await req('POST', '/api/admin/role', s.role === 'owner' ? { role: 'owner', owner_id: s.id } : { role: s.role }); question = null; log.push(`\n[${step}] 👥 vai ${s.role} ${s.id ?? ''}`); }
    else if ('setBrief' in s) { const r = await req('PATCH', `/api/brief/${s.setBrief[0]}`, { value: s.setBrief[1] }); log.push(`\n[${step}] 📝 Brief ${s.setBrief[0]} = ${JSON.stringify(s.setBrief[1])}`); if (r.statusCode !== 200) fail('expect', `sửa Brief lỗi ${r.body}`); }
    else if ('delBrief' in s) { await req('DELETE', `/api/brief/${s.delBrief}`); log.push(`\n[${step}] 📝 xoá Brief ${s.delBrief}`); }
    else { const r = await req('POST', '/api/admin/import?mode=append', { places: [], listings: [s.addListing] }); log.push(`\n[${step}] ➕ tin mới ${s.addListing.id}`); if (r.json().errors?.length) fail('expect', `nạp tin lỗi ${r.body}`); }
  }

  step = 0;
  for (const b of outgoing) {
    if (FULL_PHONE.test(noIds(b))) fail('gate', 'a full phone number was sent to the model');
    if (DESCRIPTIONS.some((x) => b.includes(x))) fail('gate', 'a listing description was sent to the model');
  }
  const calls: any[] = (await req('GET', '/api/log')).json().calls;
  if (!MOCK && calls.length !== outgoing.length) fail('gate', `log has ${calls.length} calls, provider received ${outgoing.length}`);
  await app.close();
  return { id: j.id, group: j.group, who: j.who, turns, fails, calls: calls.length, input: calls.reduce((a, c) => a + c.input_tokens, 0), output: calls.reduce((a, c) => a + c.output_tokens, 0),
    errors: calls.filter((c) => c.status !== 'ok').length, ms: Date.now() - t0, transcript: `# ${j.id} — ${j.who}\n${log.join('\n')}\n`, answers };
}

if (!MOCK && !REPLAY && !(LLM_BASE_URL && LLM_MODEL && LLM_API_KEY)) { console.error('Set LLM_BASE_URL, LLM_MODEL and LLM_API_KEY (or MOCK=1, or REPLAY=<folder of an earlier run>).'); process.exit(2); }
const want = process.argv.slice(2);
const todo = JOURNEYS.filter((j) => !want.length || want.some((w) => j.id.startsWith(w)));
mkdirSync(OUT, { recursive: true });
const results: Result[] = []; const queue = [...todo];
await Promise.all(Array.from({ length: Number(process.env.CONCURRENCY ?? (GAP_MS ? 1 : 6)) }, async () => {
  for (let j = queue.shift(); j; j = queue.shift()) {
    const r = await play(j).catch((e): Result => ({ id: j!.id, group: j!.group, who: j!.who, turns: 0, fails: [{ step: 0, kind: 'rule', msg: `crash: ${(e as Error).message}` }], calls: 0, input: 0, output: 0, errors: 0, ms: 0, transcript: '', answers: [] }));
    results.push(r); writeFileSync(join(OUT, `${r.id}.md`), r.transcript);
    if (!MOCK && !REPLAY) writeFileSync(join(OUT, `${r.id}.calls.json`), JSON.stringify(r.answers)); // in full, for a later replay
    console.log(`${r.fails.length ? '✗' : '✓'} ${r.id} ${r.turns} lượt, ${r.calls} gọi (${r.errors} lỗi), ${r.input}/${r.output} token, ${Math.round(r.ms / 1000)}s${r.fails.map((f) => `\n    [${f.step}] ${f.kind}: ${f.msg}`).join('')}`);
  }
}));
results.sort((a, b) => a.id.localeCompare(b.id));
writeFileSync(join(OUT, 'results.json'), JSON.stringify({ model: MOCK ? 'mock' : REPLAY ? `replay of ${REPLAY}` : LLM_MODEL, results: results.map(({ transcript: _t, answers: _a, ...r }) => r) }, null, 1));
const sum = (f: (r: Result) => number) => results.reduce((a, r) => a + f(r), 0);
console.log(`\n${results.filter((r) => !r.fails.length).length}/${results.length} hành trình đạt; ${sum((r) => r.turns)} lượt; ${sum((r) => r.fails.filter((f) => f.kind === 'gate').length)} lỗi cổng loại, ${sum((r) => r.fails.filter((f) => f.kind === 'rule').length)} lỗi luật chung, ${sum((r) => r.fails.filter((f) => f.kind === 'expect').length)} kỳ vọng trượt; ${sum((r) => r.calls)} lần gọi model, ${sum((r) => r.input)}/${sum((r) => r.output)} token`);
if (REPLAY) console.log(`Phát lại câu trả lời model của ${REPLAY}: ${sum((r) => r.errors)} lần gọi không có câu trả lời đã ghi (lượt đó chạy bằng bộ luật). Chỉ kiểm chứng thay đổi ở code, không kiểm chứng thay đổi prompt.`);
else if (!MOCK) console.log(`${sum((r) => r.errors)} lần gọi model lỗi, ${paced.waits()} lần phải chờ vì giới hạn gọi.${sum((r) => r.errors) ? ' Lượt có lỗi gọi model đã chạy bằng bộ luật: hành trình có "lỗi" ở trên chưa phản ánh model.' : ''}`);
