import { maskKey, sanitizeError, stripSecret } from './redact';

const KEY = 'sk-test-SECRET-1234567890';

test('maskKey: long key keeps 3 head + 4 tail chars', () => {
  expect(maskKey(KEY)).toBe('sk-…7890');
  expect(maskKey('abcdefghijk')).toBe('abc…hijk');
});
test('maskKey: short keys are fully hidden', () => {
  expect(maskKey('abcdefghij')).toBe('••••');
  expect(maskKey('')).toBe('••••');
});
test('sanitizeError removes every occurrence of the secret', () => {
  const out = sanitizeError(`bad ${KEY} and again ${KEY}`, KEY);
  expect(out).not.toContain(KEY);
  expect(out).toContain('[REDACTED]');
});
test('sanitizeError removes key-like tokens even without the secret', () => {
  for (const s of ['Bearer abcdefgh12345', 'sk-proj-abcdefgh12', 'key_live_abcdefgh', 'API KEY: xyzxyzxyzxyz'])
    expect(sanitizeError(`err: ${s}`)).not.toMatch(/abcdefgh|xyzxyzxyz/);
});
test('sanitizeError removes JSON-escaped and URL-encoded forms of the secret', () => {
  const secret = 'Zq"9/+x=Pw\\0k';
  const msg = `body ${JSON.stringify({ k: secret })} url ?k=${encodeURIComponent(secret)}`;
  const out = sanitizeError(msg, secret);
  expect(out).not.toContain(JSON.stringify(secret).slice(1, -1));
  expect(out).not.toContain(encodeURIComponent(secret));
  expect(out).not.toContain(secret);
});
test('sanitizeError keeps ordinary text and truncates very long messages', () => {
  expect(sanitizeError('response_format not supported', KEY)).toBe('response_format not supported');
  expect(sanitizeError('x'.repeat(5000)).length).toBeLessThanOrEqual(500);
});
test('stripSecret removes only the exact secret, keeps key-like prose', () => {
  expect(stripSecret(`a ${KEY} b`, KEY)).toBe('a [REDACTED] b');
  expect(stripSecret('key features of this flat', KEY)).toBe('key features of this flat');
  expect(stripSecret('unchanged', undefined)).toBe('unchanged');
});
