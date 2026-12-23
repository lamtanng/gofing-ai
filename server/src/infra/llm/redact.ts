const REDACTED = '[REDACTED]';
const MAX_LEN = 300;
/** Anything that looks like a credential: `sk-…`, `key …`, `Bearer …` followed by 8+ token chars. */
const KEY_LIKE = /(sk|key|bearer)[-_:= A-Za-z0-9]{8,}/gi;

/** For display only: `sk-…7890`. Short keys reveal nothing. */
export function maskKey(k: string): string {
  return k.length > 10 ? `${k.slice(0, 3)}…${k.slice(-4)}` : '••••';
}

/**
 * Make a message safe to return, log or show. Removes the secret (raw, JSON-escaped and URL-encoded forms) and
 * every key-like token, then truncates. Redaction runs before truncation so no partial secret survives a cut.
 */
export function sanitizeError(msg: string, secret?: string): string {
  const out = stripSecret(String(msg), secret).replace(KEY_LIKE, REDACTED);
  return out.length > MAX_LEN ? `${out.slice(0, MAX_LEN)}…` : out;
}

/** Remove only exact occurrences of the secret (for model output, where key-like words are legitimate text). */
export function stripSecret(text: string, secret?: string): string {
  if (!secret) return text;
  let out = text;
  for (const f of new Set([secret, JSON.stringify(secret).slice(1, -1), encodeURIComponent(secret)]))
    if (f) out = out.split(f).join(REDACTED);
  return out;
}
