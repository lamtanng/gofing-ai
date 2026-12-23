import { inspect } from 'node:util';
import { openDb, type Db } from '../db/db';
import { ALL_TABLES } from '../db/schema';
import { createTelemetry, type Telemetry } from '../repos/telemetry';
import { createLlm, type LlmRequest } from './client';
import { createKeyStore, type KeyStore } from './keyStore';

const KEY = 'sk-test-SECRET-1234567890';
type FakeResponse = { status: number; body: unknown } | Error;

/** Records URL, init and parsed body of each request, then replays the given responses in order. */
function fakeFetch(responses: FakeResponse[]) {
  const urls: string[] = [];
  const bodies: any[] = [];
  const inits: RequestInit[] = [];
  let i = 0;
  const f = async (url: string | URL | Request, init?: RequestInit) => {
    urls.push(String(url)); inits.push(init!); bodies.push(JSON.parse(String(init!.body)));
    const r = responses[i++];
    if (!r) throw new Error('unexpected fetch');
    if (r instanceof Error) throw r;
    return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status });
  };
  return Object.assign(f as unknown as typeof fetch, { urls, bodies, inits });
}

const req: LlmRequest = { agent: 'nlu', purpose: 'nlu', system: 'sys', user: 'hello', max_tokens: 200, json: false };
const ok = { status: 200, body: { choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 5, completion_tokens: 1 } } };

let db: Db; let tel: Telemetry; let keys: KeyStore;
beforeEach(() => {
  db = openDb(':memory:'); tel = createTelemetry(db); keys = createKeyStore();
  keys.set({ baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: KEY });
});
const llm = (f: typeof fetch, extra: Partial<Parameters<typeof createLlm>[0]> = {}) =>
  createLlm({ fetch: f, keys, telemetry: tel, mock: () => '{"mock":true}', ...extra });

/** Every value the system persisted or could show: all DB rows of every table. */
const dumpDb = () => JSON.stringify(ALL_TABLES.map((t) => db.prepare(`SELECT * FROM ${t}`).all()));

// ---- plan cases ----
test('records provider usage incl cached', async () => {
  const f = fakeFetch([{ status: 200, body: { choices: [{ message: { content: '{"a":1}' } }], usage: { prompt_tokens: 640, completion_tokens: 180, prompt_tokens_details: { cached_tokens: 128 } } } }]);
  const r = await llm(f).call(req);
  expect(r).toMatchObject({ ok: true, text: '{"a":1}', usage: { input: 640, output: 180, cached: 128 } });
  expect(tel.calls()[0]).toMatchObject({ input_tokens: 640, output_tokens: 180, cached_input_tokens: 128, usage_source: 'provider', status: 'ok', retry_of: null });
});
test('missing usage → estimated chars/3.5', async () => {
  await llm(fakeFetch([{ status: 200, body: { choices: [{ message: { content: 'xxxxxxx' } }] } }])).call({ ...req, system: '', user: 'aaaaaaa' });
  expect(tel.calls().at(-1)).toMatchObject({ usage_source: 'estimated', input_tokens: 2, output_tokens: 2 });
});
test('json mode unsupported → retry without response_format, both logged, retry_of links', async () => {
  const f = fakeFetch([{ status: 400, body: { error: { message: 'response_format not supported' } } }, { status: 200, body: { choices: [{ message: { content: '{}' } }], usage: { prompt_tokens: 10, completion_tokens: 2 } } }]);
  const r = await llm(f).call({ ...req, json: true });
  const [a, b] = tel.calls().slice(-2);
  expect(a.status).toBe('error'); expect(b.retry_of).toBe(a.call_id);
  expect(f.bodies[0].response_format).toEqual({ type: 'json_object' }); expect(f.bodies[1].response_format).toBeUndefined();
  expect(keys.jsonMode).toBe('no');
  expect(r).toMatchObject({ ok: true, call_id: b.call_id, call_ids: [a.call_id, b.call_id] });
});
test('only configured base URL is called; trailing slash handled', async () => {
  keys.set({ baseUrl: 'http://host.docker.internal:11434/v1/', model: 'm', apiKey: KEY });
  const f = fakeFetch([ok]); await llm(f).call(req);
  expect(f.urls).toEqual(['http://host.docker.internal:11434/v1/chat/completions']);
});
test('key never leaks into records, errors, masked view', async () => {
  const f = fakeFetch([{ status: 401, body: { error: { message: `Invalid key ${KEY}` } } }]);
  const r = await llm(f).call(req);
  expect(r.ok).toBe(false); expect(JSON.stringify(r)).not.toContain(KEY);
  expect(JSON.stringify(tel.calls())).not.toContain(KEY);
  expect(keys.masked().apiKeyMasked).toBe('sk-…7890');
});
test('no key → mock, logged with usage_source mock and 0 tokens', async () => {
  keys.clear(); const r = await llm(fakeFetch([])).call(req);
  expect(r.ok).toBe(true); expect(tel.calls().at(-1)).toMatchObject({ usage_source: 'mock', input_tokens: 0, output_tokens: 0 });
});
test('testConnection is logged as a call', async () => {
  await llm(fakeFetch([ok])).testConnection();
  expect(tel.calls().at(-1)).toMatchObject({ purpose: 'connection_test' });
});

// ---- request shape ----
test('request: POST, bearer auth, no redirects, timeout signal, OpenAI body, temperature 0', async () => {
  const f = fakeFetch([ok]);
  await llm(f).call({ ...req, json: true });
  const init = f.inits[0];
  expect(init.method).toBe('POST');
  expect(init.redirect).toBe('error');
  expect(init.signal).toBeInstanceOf(AbortSignal);
  expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${KEY}`);
  expect(f.bodies[0]).toEqual({
    model: 'm', messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'hello' }],
    max_tokens: 200, temperature: 0, stream: false, response_format: { type: 'json_object' },
  });
  expect(keys.jsonMode).toBe('yes');
});
test('json not requested → no response_format; jsonMode "no" → not sent again', async () => {
  const f = fakeFetch([ok, ok]);
  await llm(f).call(req);
  keys.jsonMode = 'no';
  await llm(f).call({ ...req, json: true });
  expect(f.bodies[0].response_format).toBeUndefined();
  expect(f.bodies[1].response_format).toBeUndefined();
  expect(tel.calls()).toHaveLength(2);
});
test('record carries ctx (run, task, turn), agent, subtask, model, latency and caller retry_of', async () => {
  tel.setTask('T5'); tel.nextTurn(); tel.nextTurn();
  let t = 1000;
  const r = await llm(fakeFetch([ok]), { perfNow: () => (t += 40) }).call({ ...req, agent: 'composer', purpose: 'compose', subtask_id: 'S8', retry_of: 'prev' });
  expect(tel.calls()[0]).toMatchObject({
    call_id: r.call_id, run_id: tel.ctx().run_id, task_id: 'T5', turn: 2, agent: 'composer', purpose: 'compose',
    subtask_id: 'S8', retry_of: 'prev', model: 'm', status: 'ok', latency_ms: 40,
  });
});
test('non-json 400 is not retried', async () => {
  const f = fakeFetch([{ status: 400, body: { error: { message: 'context length exceeded' } } }]);
  const r = await llm(f).call({ ...req, json: true });
  expect(r).toMatchObject({ ok: false });
  expect(f.urls).toHaveLength(1); expect(tel.calls()).toHaveLength(1);
  expect(keys.jsonMode).toBe('unknown');
});
test('json fallback that also fails leaves jsonMode unknown, both attempts logged', async () => {
  const f = fakeFetch([{ status: 400, body: { error: { message: 'response_format not supported' } } }, { status: 503, body: 'down' }]);
  const r = await llm(f).call({ ...req, json: true });
  expect(r).toMatchObject({ ok: false });
  expect(tel.calls().map((c) => c.status)).toEqual(['error', 'error']);
  expect(keys.jsonMode).toBe('unknown');
});

// ---- failure branches: always logged, never throw ----
test('5xx → error result with status code, logged with estimated input and 0 output', async () => {
  const r = await llm(fakeFetch([{ status: 502, body: 'Bad gateway' }])).call({ ...req, system: '', user: 'aaaaaaa' });
  expect(r).toMatchObject({ ok: false }); if (!r.ok) expect(r.error).toContain('502');
  expect(tel.calls()[0]).toMatchObject({ status: 'error', usage_source: 'estimated', input_tokens: 2, output_tokens: 0 });
});
test('timeout → error "timeout", logged', async () => {
  const r = await llm(fakeFetch([new DOMException('The operation was aborted due to timeout', 'TimeoutError')])).call(req);
  expect(r).toMatchObject({ ok: false, error: 'timeout' });
  expect(tel.calls()[0]).toMatchObject({ status: 'error', call_id: r.call_id });
});
test('network error → sanitized error, logged', async () => {
  const r = await llm(fakeFetch([new TypeError(`fetch failed: Authorization Bearer ${KEY}`)])).call(req);
  expect(r.ok).toBe(false); expect(JSON.stringify(r)).not.toContain(KEY);
  expect(tel.calls()).toHaveLength(1);
});
test('200 with unusable body → error "bad_response", logged (provider usage kept if present)', async () => {
  const r1 = await llm(fakeFetch([{ status: 200, body: 'not json' }])).call(req);
  const r2 = await llm(fakeFetch([{ status: 200, body: { choices: [], usage: { prompt_tokens: 9, completion_tokens: 0 } } }])).call(req);
  expect(r1).toMatchObject({ ok: false, error: 'bad_response' }); expect(r2).toMatchObject({ ok: false, error: 'bad_response' });
  expect(tel.calls().map((c) => [c.status, c.usage_source, c.input_tokens])).toEqual([['error', 'estimated', 3], ['error', 'provider', 9]]);
});
test('mock that throws → error result, still logged as mock', async () => {
  keys.clear();
  const r = await llm(fakeFetch([]), { mock: () => { throw new Error('boom'); } }).call(req);
  expect(r.ok).toBe(false);
  expect(tel.calls()[0]).toMatchObject({ usage_source: 'mock', status: 'error', model: 'mock' });
});

// ---- connection test ----
test('testConnection: re-probes json mode, reports yes on acceptance', async () => {
  keys.jsonMode = 'no';
  const f = fakeFetch([ok]);
  expect(await llm(f).testConnection()).toEqual({ ok: true, jsonMode: 'yes' });
  expect(f.bodies[0].response_format).toEqual({ type: 'json_object' });
});
test('testConnection: provider without json mode → ok, jsonMode no, both probes logged', async () => {
  const f = fakeFetch([{ status: 422, body: { error: { message: 'Unrecognized request argument supplied: response_format' } } }, ok]);
  expect(await llm(f).testConnection()).toEqual({ ok: true, jsonMode: 'no' });
  expect(tel.calls().map((c) => c.purpose)).toEqual(['connection_test', 'connection_test']);
});
test('testConnection: 401 → ok false, sanitized error', async () => {
  const r = await llm(fakeFetch([{ status: 401, body: { error: { message: `Incorrect API key provided: ${KEY}` } } }])).testConnection();
  expect(r.ok).toBe(false); expect(r.error).toContain('401'); expect(JSON.stringify(r)).not.toContain(KEY);
});
test('testConnection without config → no request, no call recorded', async () => {
  keys.clear(); const f = fakeFetch([]);
  expect(await llm(f).testConnection()).toEqual({ ok: false, jsonMode: 'no', error: 'no_config' });
  expect(f.urls).toEqual([]); expect(tel.calls()).toEqual([]);
});

// ---- key-leak sweep ----
test('key-leak sweep: provider echoes the key everywhere → nothing stored, returned or thrown contains it', async () => {
  const echo = (status: number) => ({ status, body: { error: { message: `bad ${KEY}`, key: KEY, headers: { authorization: `Bearer ${KEY}` } } } });
  const f = fakeFetch([
    echo(401), echo(500), echo(400), { status: 200, body: `<html>${KEY}</html>` },
    { status: 200, body: { choices: [{ message: { content: `your key is ${KEY}` } }] } },
    new Error(`connect ECONNREFUSED ${KEY}`), new DOMException(KEY, 'TimeoutError'),
    echo(422), echo(422),
  ]);
  const client = llm(f);
  const outputs: unknown[] = [];
  for (let i = 0; i < 7; i++) outputs.push(await client.call({ ...req, json: i === 2 }));
  outputs.push(await client.testConnection());
  expect(f.urls.every((u) => u === 'https://api.example.com/v1/chat/completions')).toBe(true);
  for (const o of outputs) { expect(JSON.stringify(o)).not.toContain(KEY); expect(inspect(o, { depth: 10 })).not.toContain(KEY); }
  expect(dumpDb()).not.toContain(KEY);
  expect(JSON.stringify(tel.calls())).not.toContain(KEY);
  expect(inspect(client, { depth: 10, showHidden: true })).not.toContain(KEY);
  expect(JSON.stringify(keys) + JSON.stringify(keys.masked())).not.toContain(KEY);
  // every attempt was recorded
  expect(tel.calls().length).toBe(f.urls.length);
});
test('request bodies never contain the key (only the Authorization header does)', async () => {
  const f = fakeFetch([ok]);
  await llm(f).call(req);
  expect(JSON.stringify(f.bodies)).not.toContain(KEY);
});

test('bare 400 while json mode is still unknown → one retry without response_format', async () => {
  const f = fakeFetch([{ status: 400, body: { error: { message: 'Bad Request' } } }, ok]);
  const r = await llm(f).call({ ...req, json: true });
  expect(r.ok).toBe(true); expect(f.bodies[1].response_format).toBeUndefined(); expect(keys.jsonMode).toBe('no');
  expect(tel.calls().slice(-1)[0].retry_of).toBe(tel.calls().slice(-2)[0].call_id);
});
test('bare 400 once json mode is known to work → no blind retry', async () => {
  keys.jsonMode = 'yes';
  const f = fakeFetch([{ status: 400, body: { error: { message: 'Bad Request' } } }, ok]);
  const r = await llm(f).call({ ...req, json: true });
  expect(r.ok).toBe(false); expect(f.bodies).toHaveLength(1);
});
test('gateway that streams unless told not to (9router) → plain JSON answer with provider usage', async () => {
  const gateway = async (_url: unknown, init?: RequestInit) => JSON.parse(String(init!.body)).stream === false
    ? new Response(JSON.stringify(ok.body), { status: 200 })
    : new Response('data: {"choices":[{"delta":{"content":"{}"}}]}\n\ndata: [DONE]\n\n', { status: 200 });
  const r = await llm(gateway as unknown as typeof fetch).call(req);
  expect(r).toMatchObject({ ok: true, text: '{"ok":true}' });
  expect(tel.calls().at(-1)).toMatchObject({ usage_source: 'provider', input_tokens: 5, output_tokens: 1 });
});

test('a failed call is logged with its error code only, never the provider text', async () => {
  const f = fakeFetch([{ status: 429, body: { error: { message: `rate limited for ${KEY} 0901234567` } } }]);
  await llm(f).call(req);
  const c = tel.calls().slice(-1)[0]; expect(c).toMatchObject({ status: 'error', error_code: 'http_429' });
  expect(JSON.stringify(c)).not.toMatch(/rate limited|SECRET|0901234567/);
  await llm(fakeFetch([ok])).call(req); expect(tel.calls().slice(-1)[0].error_code).toBeUndefined();
});
