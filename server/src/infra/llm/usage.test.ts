import { estimateTokens, parseUsage } from './usage';

test('estimateTokens = ceil(chars / 3.5)', () => {
  expect(estimateTokens('')).toBe(0);
  expect(estimateTokens('aaaaaaa')).toBe(2);
  expect(estimateTokens('a'.repeat(8))).toBe(3);
});
test('parseUsage reads OpenAI usage incl cached tokens', () => {
  expect(parseUsage({ usage: { prompt_tokens: 640, completion_tokens: 180, prompt_tokens_details: { cached_tokens: 128 } } }))
    .toEqual({ input: 640, output: 180, cached: 128 });
  expect(parseUsage({ usage: { prompt_tokens: 10, completion_tokens: 2 } })).toEqual({ input: 10, output: 2, cached: 0 });
});
test('parseUsage accepts DeepSeek-style cache hit field', () => {
  expect(parseUsage({ usage: { prompt_tokens: 10, completion_tokens: 2, prompt_cache_hit_tokens: 4 } }))
    .toEqual({ input: 10, output: 2, cached: 4 });
});
test('parseUsage → null when usage missing or malformed', () => {
  expect(parseUsage({})).toBeNull();
  expect(parseUsage(null)).toBeNull();
  expect(parseUsage({ usage: { prompt_tokens: 10 } })).toBeNull();
  expect(parseUsage({ usage: { prompt_tokens: -1, completion_tokens: 2 } })).toBeNull();
  expect(parseUsage({ usage: { prompt_tokens: '10', completion_tokens: 2 } })).toBeNull();
});
test('parseUsage clamps cached to input and ignores junk cached values', () => {
  expect(parseUsage({ usage: { prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 99 } } })!.cached).toBe(10);
  expect(parseUsage({ usage: { prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 'x' } } })!.cached).toBe(0);
});
