export type Usage = { input: number; output: number; cached: number };

/** Fallback when the provider reports no usage: characters / 3.5, rounded up. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}

const count = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);

/** Provider-reported usage from an OpenAI-compatible response body; null unless both prompt and completion counts are valid. */
export function parseUsage(body: unknown): Usage | null {
  const u = (body as { usage?: Record<string, unknown> } | null)?.usage;
  if (!u || typeof u !== 'object') return null;
  const input = count(u.prompt_tokens);
  const output = count(u.completion_tokens);
  if (input === null || output === null) return null;
  const details = u.prompt_tokens_details as Record<string, unknown> | undefined;
  const cached = count(details?.cached_tokens) ?? count(u.prompt_cache_hit_tokens) ?? 0;
  return { input, output, cached: Math.min(cached, input) };
}
