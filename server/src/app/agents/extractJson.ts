const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function tryParse(s: string): Record<string, unknown> | null {
  try { const v = JSON.parse(s); return isObject(v) ? v : null; } catch { return null; }
}

/** End index (exclusive) of the balanced {...} starting at `start`, honouring JSON strings; -1 if unbalanced. */
function balancedEnd(s: string, start: number): number {
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i + 1;
  }
  return -1;
}

/**
 * Pull one JSON object out of a model reply: plain JSON, a ```json fence, or an object embedded in prose.
 * Returns null when no complete object parses (the caller then retries or falls back).
 */
export function extractJson(text: string): Record<string, unknown> | null {
  const direct = tryParse(text.trim());
  if (direct) return direct;
  for (const m of text.matchAll(/```[a-zA-Z]*\s*\n?([\s\S]*?)```/g)) {
    const v = tryParse(m[1].trim());
    if (v) return v;
  }
  for (let i = text.indexOf('{'); i !== -1; i = text.indexOf('{', i + 1)) {
    const end = balancedEnd(text, i);
    if (end === -1) continue;
    const v = tryParse(text.slice(i, end));
    if (v) return v;
  }
  return null;
}
