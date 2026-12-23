import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createGateway } from './gateway';

const seed = JSON.parse(readFileSync(new URL('../../../data/sample.json', import.meta.url), 'utf8'));
const KEY = 'sk-test-owner-key-000000001234';
const OWNER_CFG = { baseUrl: 'http://provider.test/v1', model: 'm1', apiKey: KEY };
let gw: Awaited<ReturnType<typeof createGateway>>; let base: string; let sent: { url: string; auth: string }[];
const start = async (over = {}) => {
  sent = [];
  const fakeFetch = (async (url: any, init: any) => {
    sent.push({ url: String(url), auth: new Headers(init.headers).get('authorization') ?? '' });
    const content = JSON.stringify({ intent: 'smalltalk', goals: [], patch: [], refs: [], places_raw: [], vague: [] });
    return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  gw = await createGateway({ seed, fetch: fakeFetch, ...over });
  await new Promise<void>((r) => gw.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(gw.server.address() as AddressInfo).port}`;
};
beforeEach(() => start());
afterEach(() => gw.close());

/** One browser: keeps its cookie. Through the tunnel unless local. */
function browser(local = false) {
  let cookie = '';
  return async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, { method, headers: { ...(cookie && { cookie }), ...(!local && { 'x-forwarded-for': '203.0.113.9' }), ...(body !== undefined && { 'content-type': 'application/json' }) }, ...(body !== undefined && { body: JSON.stringify(body) }) });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const text = await res.text();
    return { status: res.status, set, text, json: () => JSON.parse(text) };
  };
}
const ask = 'tìm căn Bình Thạnh 2 phòng ngủ tối đa 15 triệu';

test('two browsers never see or change each other: chat, brief, role, reset', async () => {
  const a = browser(); const b = browser();
  await a('POST', '/api/chat', { text: ask });
  expect((await b('GET', '/api/session')).json().messages).toEqual([]); expect((await b('GET', '/api/brief')).json()).toEqual({});
  await b('POST', '/api/admin/role', { role: 'owner', owner_id: 'U045' });
  expect((await a('GET', '/api/session')).json().viewer.role).toBe('guest');
  await b('POST', '/api/admin/reset', {});
  expect((await a('GET', '/api/session')).json().messages).toHaveLength(2);
});
test('the owner sets the provider once on this machine; every visitor, old or new, uses it', async () => {
  const early = browser(); await early('GET', '/api/session');
  const owner = browser(true);
  expect((await owner('POST', '/api/settings/llm', OWNER_CFG)).status).toBe(200);
  for (const v of [early, browser()]) {
    const r = await v('GET', '/api/settings/llm'); expect(r.json().hasKey).toBe(true); expect(r.text).not.toContain(KEY);
    sent = []; await v('POST', '/api/chat', { text: 'một câu tự do bất kỳ' });
    expect(sent[0]).toEqual({ url: 'http://provider.test/v1/chat/completions', auth: `Bearer ${KEY}` });
  }
  await owner('DELETE', '/api/settings/llm'); expect((await early('GET', '/api/settings/llm')).json().hasKey).toBe(false);
});
test('visitors cannot change or remove the provider, and an invalid one from the owner is not shared', async () => {
  const owner = browser(true); await owner('POST', '/api/settings/llm', OWNER_CFG);
  const v = browser();
  expect((await v('POST', '/api/settings/llm', { ...OWNER_CFG, baseUrl: 'http://evil.test' })).status).toBe(403);
  expect((await v('DELETE', '/api/settings/llm')).status).toBe(403);
  expect((await v('POST', '/api/settings/llm/', OWNER_CFG)).status).not.toBe(200); expect((await v('POST', '/api/settings/%6clm', OWNER_CFG)).status).toBe(403);
  expect((await owner('POST', '/api/settings/llm', { ...OWNER_CFG, baseUrl: 'nope' })).status).toBe(400);
  expect((await v('GET', '/api/settings/llm')).json().baseUrl).toBe(OWNER_CFG.baseUrl);
});
test('the cookie is only an id: http-only, and a made-up one is replaced', async () => {
  const r = await browser()('GET', '/api/session'); expect(r.set).toMatch(/^gf_visitor=[0-9a-f-]{36};.*HttpOnly/);
  const res = await fetch(`${base}/api/session`, { headers: { cookie: 'gf_visitor=../../x' } }); expect(res.headers.get('set-cookie')).toMatch(/^gf_visitor=[0-9a-f-]{36};/);
});
test('the number of live visitors is capped: the one idle longest is dropped and starts clean', async () => {
  await gw.close(); await start({ maxVisitors: 2 });
  const [a, b, c] = [browser(), browser(), browser()];
  await a('POST', '/api/chat', { text: ask }); await b('POST', '/api/chat', { text: ask }); await a('GET', '/api/session');
  await c('GET', '/api/session'); expect(gw.visitors()).toBe(2);
  expect((await a('GET', '/api/session')).json().messages).toHaveLength(2); expect((await b('GET', '/api/session')).json().messages).toEqual([]);
});
