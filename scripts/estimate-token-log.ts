/**
 * Reproducible ESTIMATED token log for the sample task (no API key needed):
 *   npx tsx scripts/estimate-token-log.ts > docs/sample-token-log.estimated.json
 * The app runs end to end with a loopback "provider" that answers like mock mode but reports no usage,
 * so llm.call meters every call with usage_source "estimated" from the real prompts it sent.
 * This is NOT a provider measurement; for real numbers set a provider in Settings and export /api/log/export.
 */
import { readFileSync } from 'node:fs';
import { buildApp } from '../server/src/app';
import { mockResponder } from '../server/src/app/agents/mock';
import { COMPOSER_SYSTEM, NLU_SYSTEM } from '../server/src/app/agents/prompts';

const TASK = process.argv[2] ?? 'Tìm cho mình căn thuê ở Bình Thạnh hoặc Phú Nhuận, tối đa 12 triệu, 2 phòng ngủ, nuôi mèo được. Chọn 3 căn tốt nhất, so sánh quãng đường tới quận 1, rồi đặt lịch xem căn tốt nhất vào thứ 7 này và soạn sẵn tin nhắn cho chủ nhà.';
const seed = JSON.parse(readFileSync(new URL('../data/sample.json', import.meta.url), 'utf8'));

const loopback = (async (_url: string, init: { body: string }) => {
  const body = JSON.parse(init.body);
  const system = body.messages.find((m: any) => m.role === 'system')?.content ?? '';
  const user = body.messages.find((m: any) => m.role === 'user')?.content ?? '';
  const agent = system === NLU_SYSTEM ? 'nlu' : system === COMPOSER_SYSTEM ? 'composer' : 'other';
  const content = mockResponder({ agent, user });
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
}) as unknown as typeof fetch;

const app = await buildApp({ dbPath: ':memory:', secret: 'estimate', fetch: loopback, seed });
const post = (url: string, payload: unknown) => app.inject({ method: 'POST', url, payload: payload as object });
await post('/api/admin/clock', { iso: '2026-12-17T10:00:00+07:00' });
await post('/api/settings/llm', { baseUrl: 'http://loopback.invalid/v1', model: 'loopback-estimate', apiKey: 'not-a-real-key' });
await post('/api/admin/task', { task_id: 'T1' });
await post('/api/chat', { text: TASK });
process.stdout.write(JSON.stringify((await app.inject({ url: '/api/log/export' })).json(), null, 2) + '\n');
await app.close();
