/**
 * Measure how well the model labels messages, apart from everything the app does afterwards.
 *
 *   LLM_BASE_URL=http://localhost:20128/v1 LLM_MODEL=<model> LLM_API_KEY=… node --import tsx scripts/nlu-eval/run.ts [label or id…]
 *
 * Env: CONCURRENCY (default 4), OUT (default .superpowers/nlu-eval), MOCK=1 to grade the rule parser instead of a model,
 * GAP_MS (least time between two model calls, default 4500 ≈ 13 calls a minute; 0 = none), RATE_WAIT_MS (first wait after a rate refusal, default 15000).
 * Every sentence goes through the app's own nlu agent: same prompt, same client, same call log. Two readings are graded:
 *   model: what the model returned;
 *   final: that reading after code checked it against the message (reconcile) and normalized the values.
 * The key is read from the environment, kept in memory and never written to the report.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NluOutput } from '../../shared/src/contracts';
import { mockResponder } from '../../server/src/app/agents/mock';
import { runNlu, type ScreenState } from '../../server/src/app/agents/nlu';
import type { LlmLike } from '../../server/src/app/agents/types';
import { normalizePatch } from '../../server/src/core/nlu/normalizePatch';
import { reconcile } from '../../server/src/core/nlu/reconcile';
import { scrubPii } from '../../server/src/core/privacy/pii';
import { openDb } from '../../server/src/infra/db/db';
import { createLlm } from '../../server/src/infra/llm/client';
import { createKeyStore } from '../../server/src/infra/llm/keyStore';
import { createTelemetry } from '../../server/src/infra/repos/telemetry';
import { pacedFetch } from '../lib/pacedFetch';
import { CASES } from './cases';
import { grade, type Case } from './grade';

const { LLM_BASE_URL = '', LLM_MODEL = '', LLM_API_KEY = '', MOCK } = process.env;
const OUT = process.env.OUT ?? '.superpowers/nlu-eval';
const NOW = new Date('2026-12-17T10:00:00+07:00');
const seed = JSON.parse(readFileSync(new URL('../../data/sample.json', import.meta.url), 'utf8'));
const listingIds: string[] = seed.listings.map((l: any) => l.id);

if (!MOCK && !(LLM_BASE_URL && LLM_MODEL && LLM_API_KEY)) { console.error('Set LLM_BASE_URL, LLM_MODEL and LLM_API_KEY (or MOCK=1).'); process.exit(2); }
const telemetry = createTelemetry(openDb(':memory:'), { now: () => NOW });
const keys = createKeyStore();
if (!MOCK) keys.set({ baseUrl: LLM_BASE_URL, model: LLM_MODEL, apiKey: LLM_API_KEY });
/** With a real model, calls are spaced out and a rate refusal is waited out (see scripts/lib/pacedFetch.ts). */
const GAP_MS = MOCK ? 0 : Number(process.env.GAP_MS ?? 4500);
const paced = pacedFetch((...a) => fetch(...a), { gapMs: GAP_MS, waitMs: Number(process.env.RATE_WAIT_MS ?? 15_000),
  onWait: (ms, n) => console.log(`  … bị giới hạn gọi, chờ ${Math.round(ms / 1000)}s rồi gửi lại (lần ${n})`) });
const client = createLlm({ fetch: paced, keys, telemetry, mock: mockResponder });
const safe = (s: string) => (LLM_API_KEY ? s.split(LLM_API_KEY).join('***') : s);

type Row = { id: string; label: string; set: Case['set']; text: string; source: 'model' | 'rule'; raw: string[]; model: NluOutput; final: NluOutput; values: Record<string, unknown>; missModel: string[]; missFinal: string[] };

async function play(c: Case): Promise<Row> {
  const raw: string[] = [];
  const llm: LlmLike = { call: async (req) => { const r = await client.call(req); raw.push(safe(r.ok ? r.text : `ERROR ${r.error}`)); return r; } };
  const text = scrubPii(c.text).text;
  // The same screen state the app would send: listings shown, the open one, and Saturday's viewing when a card waits or is confirmed.
  const state: ScreenState = { list: c.ctx?.list ?? 0, ...(c.ctx?.focus && { focus: c.ctx.focus }), ...(c.ctx?.booking && { card: 'T7 19/12 10:00' }), ...(c.ctx?.booked && { booked: 'T7 19/12 10:00' }), ...(c.ctx?.owners && { owners: c.ctx.owners }) };
  const { output, source } = await runNlu(llm, { text, briefSummary: c.ctx?.brief ?? '', recent: c.ctx?.recent ?? [], state });
  const final = reconcile(output, text, { lastResults: listingIds.slice(0, c.ctx?.list ?? 0), listingIds, places: seed.places, booking: !!c.ctx?.booking,
    owners: (c.ctx?.owners ?? []).map((name, i) => ({ id: listingIds[i], name })) }).nlu;
  const values = Object.fromEntries(normalizePatch(final, NOW, seed.places).items.map((i) => [i.key, i.value]));
  // A reading that came from the rule parser because the model failed twice is not the model's: it counts as a miss.
  const missModel = source !== 'rule' ? grade(c.want, output, undefined, c.ctx?.owners) : [raw.at(-1)?.startsWith('ERROR') ? 'gọi model lỗi (chưa phải model đọc sai)' : 'model không trả được JSON hợp lệ'];
  return { id: c.id, label: c.label, set: c.set, text: c.text, source, raw, model: output, final, values, missModel, missFinal: grade(c.want, final, values, c.ctx?.owners) };
}

const want = process.argv.slice(2);
const todo = CASES.filter((c) => !want.length || want.some((w) => c.label === w || c.id.startsWith(w)));
mkdirSync(OUT, { recursive: true });
const rows: Row[] = []; const queue = [...todo];
await Promise.all(Array.from({ length: Number(process.env.CONCURRENCY ?? 4) }, async () => {
  for (let c = queue.shift(); c; c = queue.shift()) {
    const r = await play(c); rows.push(r);
    console.log(`${r.missModel.length ? '✗' : '✓'}${r.missFinal.length ? '✗' : '✓'} ${r.id}  ${r.text.slice(0, 70)}${[...new Set([...r.missModel, ...r.missFinal])].map((m) => `\n     ${m}`).join('')}`);
  }
}));
rows.sort((a, b) => todo.findIndex((c) => c.id === a.id) - todo.findIndex((c) => c.id === b.id));

const pct = (n: number, of: number) => (of ? `${n}/${of} (${Math.round((n / of) * 100)}%)` : '—');
const score = (rs: Row[]) => [pct(rs.filter((r) => !r.missModel.length).length, rs.length), pct(rs.filter((r) => !r.missFinal.length).length, rs.length)];
const labels = [...new Set(todo.map((c) => c.label))];
const table = [
  '| Nhãn | Câu đã thấy: model | sau khi code kiểm | Câu mới: model | sau khi code kiểm |', '|---|---|---|---|---|',
  ...[...labels, 'TỔNG'].map((l) => {
    const of = (set: Case['set']) => score(rows.filter((r) => (l === 'TỔNG' || r.label === l) && r.set === set));
    return `| ${l} | ${of('dev').join(' | ')} | ${of('new').join(' | ')} |`;
  }),
];
const calls = telemetry.calls();
const usage = `${calls.length} lần gọi model, ${calls.filter((c) => c.status !== 'ok').length} lỗi, trung bình ${Math.round(calls.reduce((a, c) => a + c.input_tokens, 0) / Math.max(1, calls.length))} token vào / ${Math.round(calls.reduce((a, c) => a + c.output_tokens, 0) / Math.max(1, calls.length))} token ra mỗi lần`;
const unanswered = rows.filter((r) => r.source === 'rule' && r.raw.at(-1)?.startsWith('ERROR')).length;
const pace = MOCK ? [] : [`${paced.waits()} lần phải chờ vì giới hạn gọi; ${unanswered} câu model không trả lời được${unanswered ? ' (bảng dưới tính các câu này là trượt: hãy chạy lại riêng chúng trước khi kết luận)' : ''}.`, ''];
const failed = rows.filter((r) => r.missModel.length || r.missFinal.length);
const one = (o: unknown) => JSON.stringify(o);
const report = [
  `# Chấm nhãn NLU — ${MOCK ? 'bộ luật (không có model)' : LLM_MODEL}`, '', `${rows.length} câu. ${usage}.`, '', ...pace,
  '"model": đúng như model trả về. "sau khi code kiểm": sau `reconcile` và chuẩn hoá giá trị, là thứ app thực sự dùng.', '', ...table, '',
  `## ${failed.length} câu chưa đạt`, '',
  ...failed.flatMap((r) => [
    `### ${r.id} (${r.set === 'dev' ? 'đã thấy' : 'mới'}) — ${r.text}`,
    ...(r.missModel.length ? [`- model trượt: ${r.missModel.join('; ')}`] : []),
    ...(r.missFinal.length ? [`- sau khi code kiểm vẫn trượt: ${r.missFinal.join('; ')}`] : ['- code đã sửa được']),
    `- model trả: \`${r.raw.at(-1) ?? ''}\``, `- app dùng: \`${one(r.final)}\` → \`${one(r.values)}\``, '',
  ]),
].join('\n');
writeFileSync(join(OUT, 'report.md'), report);
writeFileSync(join(OUT, 'results.json'), JSON.stringify({ model: MOCK ? 'mock' : LLM_MODEL, rows }, null, 1));
console.log(`\n${table.join('\n')}\n\n${usage}\n${pace.join('')}\nBáo cáo: ${join(OUT, 'report.md')}`);
