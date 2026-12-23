// @vitest-environment jsdom
import { vi } from 'vitest';
import { ApiError, createApi, type Api } from './client';

const KEY = 'sk-test-SECRET-1234567890';

function fake(body: unknown = {}, status = 200) {
  const calls: { url: string; method: string; body: unknown; headers: Record<string, string> }[] = [];
  const fn = vi.fn(async (url: any, init: RequestInit = {}) => {
    calls.push({
      url: String(url), method: init.method ?? 'GET', headers: (init.headers ?? {}) as Record<string, string>,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  });
  return { api: createApi(fn as unknown as typeof fetch), calls };
}

const cases: [string, (a: Api) => Promise<unknown>, string, string, unknown?][] = [
  ['chat', (a) => a.chat({ text: 'xin chào' }), 'POST', '/api/chat', { text: 'xin chào' }],
  ['session', (a) => a.session(), 'GET', '/api/session'],
  ['brief', (a) => a.getBrief(), 'GET', '/api/brief'],
  ['patch brief', (a) => a.patchBrief('bedrooms', 3), 'PATCH', '/api/brief/bedrooms', { value: 3 }],
  ['delete criterion', (a) => a.deleteBrief('pet'), 'DELETE', '/api/brief/pet'],
  ['clear brief', (a) => a.clearBrief(), 'DELETE', '/api/brief'],
  ['edit card', (a) => a.editConfirmation('CF-1', { note: 'a' }), 'POST', '/api/confirmations/CF-1/edit', { note: 'a' }],
  ['execute card', (a) => a.executeConfirmation('CF-1', 't1'), 'POST', '/api/confirmations/CF-1/execute', { token: 't1' }],
  ['cancel card', (a) => a.cancelConfirmation('CF-1'), 'POST', '/api/confirmations/CF-1/cancel', undefined],
  ['plan', (a) => a.getPlan('PL-1'), 'GET', '/api/plans/PL-1'],
  ['log', (a) => a.getLog(), 'GET', '/api/log'],
  ['audit', (a) => a.getAudit(), 'GET', '/api/audit'],
  ['get settings', (a) => a.getLlmSettings(), 'GET', '/api/settings/llm'],
  ['save settings', (a) => a.saveLlmSettings({ baseUrl: 'http://x/v1', model: 'm', apiKey: KEY }), 'POST', '/api/settings/llm', { baseUrl: 'http://x/v1', model: 'm', apiKey: KEY }],
  ['test settings', (a) => a.testLlm(), 'POST', '/api/settings/llm/test'],
  ['delete key', (a) => a.deleteLlmSettings(), 'DELETE', '/api/settings/llm'],
  ['import', (a) => a.importData('replace', { listings: [] }), 'POST', '/api/admin/import?mode=replace', { listings: [] }],
  ['new session', (a) => a.newSession(), 'POST', '/api/admin/new-session'],
  ['reset', (a) => a.reset(), 'POST', '/api/admin/reset'],
  ['role', (a) => a.setRole('owner', 'U1'), 'POST', '/api/admin/role', { role: 'owner', owner_id: 'U1' }],
  ['clock', (a) => a.setClock('2026-01-02T03:04:00+07:00'), 'POST', '/api/admin/clock', { iso: '2026-01-02T03:04:00+07:00' }],
  ['task', (a) => a.setTask('T9'), 'POST', '/api/admin/task', { task_id: 'T9' }],
];

test.each(cases)('%s calls the right endpoint', async (_n, call, method, url, body) => {
  const f = fake();
  await call(f.api);
  expect(f.calls).toHaveLength(1);
  expect(f.calls[0]).toMatchObject({ method, url });
  expect(f.calls[0].body).toEqual(body);
  // bodyless requests must not claim a JSON body (the server rejects an empty one)
  expect(f.calls[0].headers['content-type']).toBe(body === undefined ? undefined : 'application/json');
});

test('the key is never written to browser storage or cookies', async () => {
  const set = vi.spyOn(Storage.prototype, 'setItem');
  const f = fake({ hasKey: true });
  await f.api.saveLlmSettings({ baseUrl: 'http://x/v1', model: 'm', apiKey: KEY });
  expect(set).not.toHaveBeenCalled();
  expect(document.cookie).toBe('');
  expect(f.calls[0].url).not.toContain(KEY);
});

test('settings view keeps only the masked fields, so a key echoed by mistake never enters the cache', async () => {
  const f = fake({ hasKey: true, baseUrl: 'http://x/v1', model: 'm', apiKeyMasked: 'sk-…7890', apiKey: KEY });
  const s = await f.api.getLlmSettings();
  expect(s).toEqual({ hasKey: true, baseUrl: 'http://x/v1', model: 'm', apiKeyMasked: 'sk-…7890' });
});

test('errors carry status and execute failure reason', async () => {
  const f = fake({ ok: false, reason: 'dependency_pending' }, 409);
  const err = await f.api.executeConfirmation('CF-1', 't').catch((e) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect(err).toMatchObject({ status: 409, reason: 'dependency_pending' });
});

test('a 200 body with ok:false is still a failed execute', async () => {
  const f = fake({ ok: false, reason: 'used' });
  await expect(f.api.executeConfirmation('CF-1', 't')).rejects.toMatchObject({ reason: 'used' });
});
