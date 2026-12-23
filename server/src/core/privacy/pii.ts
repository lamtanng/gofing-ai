import { findPhones } from './phone';

export type PiiKind = 'phone' | 'email' | 'id_number' | 'bank_account';
type Span = { start: number; end: number; kind: PiiKind };

const TAG: Record<PiiKind, string> = { phone: '[SĐT]', email: '[EMAIL]', id_number: '[CCCD]', bank_account: '[STK]' };
// Higher priority wins when spans overlap.
const PRIORITY: PiiKind[] = ['email', 'bank_account', 'phone', 'id_number'];

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const BANK = /(?:stk|số tài khoản|so tai khoan)\s*:?\s*(\d(?:[\s.\-]?\d){7,15})(?!\d)/gi;
const ID_KEYWORD = /(?:cmnd|cccd|cmt|căn cước|can cuoc)\s*:?\s*(\d{12}|\d{9})(?!\d)/gi;
const ID_12 = /(?<!\d)\d{12}(?!\d)/g;

function valueSpans(re: RegExp, text: string, kind: PiiKind): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(re)) {
    const value = m[1] ?? m[0];
    const start = m.index! + m[0].lastIndexOf(value);
    out.push({ start, end: start + value.length, kind });
  }
  return out;
}

/**
 * Replace personal data in user-typed text before it is stored or sent to a model.
 * Keywords stay ("stk", "cccd") so the sentence still reads naturally; only the values are replaced.
 */
export function scrubPii(text: string): { text: string; found: PiiKind[] } {
  const candidates: Span[] = [
    ...valueSpans(EMAIL, text, 'email'),
    ...valueSpans(BANK, text, 'bank_account'),
    ...findPhones(text).map((p) => ({ start: p.start, end: p.end, kind: 'phone' as const })),
    ...valueSpans(ID_KEYWORD, text, 'id_number'),
    ...valueSpans(ID_12, text, 'id_number'),
  ].sort((a, b) => PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind));

  const kept: Span[] = [];
  for (const s of candidates) if (!kept.some((k) => s.start < k.end && k.start < s.end)) kept.push(s);
  kept.sort((a, b) => a.start - b.start);

  let out = '';
  let pos = 0;
  for (const s of kept) {
    out += text.slice(pos, s.start) + TAG[s.kind];
    pos = s.end;
  }
  out += text.slice(pos);
  return { text: out, found: [...new Set(kept.map((s) => s.kind))] };
}
