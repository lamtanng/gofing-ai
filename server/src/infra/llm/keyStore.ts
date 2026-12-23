import { maskKey } from './redact';

export type LlmConfig = { baseUrl: string; model: string; apiKey: string };
export type JsonMode = 'unknown' | 'yes' | 'no';
export type MaskedConfig = { baseUrl: string; model: string; apiKeyMasked: string; hasKey: boolean };

/** The only URL the client may call: `{baseUrl}/chat/completions`, trailing slashes removed, full endpoint accepted. */
export function chatCompletionsUrl(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
}

function validBaseUrl(u: string): boolean {
  try {
    const p = new URL(u).protocol;
    return p === 'http:' || p === 'https:';
  } catch {
    return false;
  }
}

/**
 * Process-RAM-only holder of the provider config. The key lives in a closure variable, never on the returned
 * object, so stringifying or inspecting the store cannot reveal it. Errors are fixed codes and never echo input.
 */
export function createKeyStore() {
  let cfg: LlmConfig | null = null;
  const store = {
    /** Whether the configured provider accepts `response_format: json_object`; reset whenever the config changes. */
    jsonMode: 'unknown' as JsonMode,
    set(c: LlmConfig) {
      const next = { baseUrl: String(c.baseUrl ?? '').trim(), model: String(c.model ?? '').trim(), apiKey: String(c.apiKey ?? '').trim() };
      if (!validBaseUrl(next.baseUrl)) throw new Error('invalid_base_url');
      if (!next.model) throw new Error('invalid_model');
      if (!next.apiKey) throw new Error('invalid_api_key');
      cfg = next;
      store.jsonMode = 'unknown';
    },
    get: (): LlmConfig | null => (cfg ? { ...cfg } : null),
    clear() {
      cfg = null;
      store.jsonMode = 'unknown';
    },
    masked: (): MaskedConfig =>
      cfg
        ? { baseUrl: cfg.baseUrl, model: cfg.model, apiKeyMasked: maskKey(cfg.apiKey), hasKey: true }
        : { baseUrl: '', model: '', apiKeyMasked: '', hasKey: false },
  };
  return store;
}
export type KeyStore = ReturnType<typeof createKeyStore>;
