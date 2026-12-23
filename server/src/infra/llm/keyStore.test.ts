import { inspect } from 'node:util';
import { chatCompletionsUrl, createKeyStore } from './keyStore';

const KEY = 'sk-test-SECRET-1234567890';
const CFG = { baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: KEY };

test('empty store: get → null, masked shows nothing, jsonMode unknown', () => {
  const k = createKeyStore();
  expect(k.get()).toBeNull();
  expect(k.masked()).toEqual({ baseUrl: '', model: '', apiKeyMasked: '', hasKey: false });
  expect(k.jsonMode).toBe('unknown');
});
test('set → get returns config, masked hides key', () => {
  const k = createKeyStore();
  k.set(CFG);
  expect(k.get()).toEqual(CFG);
  expect(k.masked()).toEqual({ baseUrl: CFG.baseUrl, model: 'm', apiKeyMasked: 'sk-…7890', hasKey: true });
  expect(JSON.stringify(k.masked())).not.toContain(KEY);
});
test('set trims inputs', () => {
  const k = createKeyStore();
  k.set({ baseUrl: '  http://h:1/v1/ ', model: ' m ', apiKey: ` ${KEY}\n` });
  expect(k.get()).toEqual({ baseUrl: 'http://h:1/v1/', model: 'm', apiKey: KEY });
});
test('the store object itself never exposes the key (stringify / inspect)', () => {
  const k = createKeyStore();
  k.set(CFG);
  expect(JSON.stringify(k)).not.toContain(KEY);
  expect(inspect(k, { depth: 10, showHidden: true })).not.toContain(KEY);
});
test('get returns a copy: mutating it does not change the store', () => {
  const k = createKeyStore();
  k.set(CFG);
  k.get()!.baseUrl = 'http://evil.example';
  expect(k.get()!.baseUrl).toBe(CFG.baseUrl);
});
test('clear removes config and resets jsonMode', () => {
  const k = createKeyStore();
  k.set(CFG); k.jsonMode = 'no'; k.clear();
  expect(k.get()).toBeNull(); expect(k.masked().hasKey).toBe(false); expect(k.jsonMode).toBe('unknown');
});
test('set resets jsonMode (new provider must be probed again)', () => {
  const k = createKeyStore();
  k.set(CFG); k.jsonMode = 'yes'; k.set({ ...CFG, model: 'other' });
  expect(k.jsonMode).toBe('unknown');
});
test('invalid input is rejected without echoing the key and keeps previous config', () => {
  const k = createKeyStore();
  k.set(CFG);
  for (const bad of [{ ...CFG, baseUrl: 'ftp://x' }, { ...CFG, baseUrl: `not a url ${KEY}` }, { ...CFG, model: ' ' }, { ...CFG, apiKey: '  ' }]) {
    let msg = '';
    try { k.set(bad); } catch (e) { msg = (e as Error).message; }
    expect(msg).not.toBe('');
    expect(msg).not.toContain(KEY);
  }
  expect(k.get()).toEqual(CFG);
});
test('chatCompletionsUrl normalises trailing slashes and full endpoint input', () => {
  expect(chatCompletionsUrl('http://host.docker.internal:11434/v1/')).toBe('http://host.docker.internal:11434/v1/chat/completions');
  expect(chatCompletionsUrl('http://h/v1///')).toBe('http://h/v1/chat/completions');
  expect(chatCompletionsUrl('https://api.example.com/v1')).toBe('https://api.example.com/v1/chat/completions');
  expect(chatCompletionsUrl('https://api.example.com/v1/chat/completions/')).toBe('https://api.example.com/v1/chat/completions');
});
