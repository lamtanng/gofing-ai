import type { BriefKey } from '@gofind/shared/contracts';
import { parseMoney } from '@gofind/shared/normalize/money';
import { resolveDateTime } from '@gofind/shared/normalize/date';
import { fold } from '@gofind/shared/normalize/text';

/** Structural subset of Task 11's Question: all the fast path needs. */
export type PendingQuestion = { id: string; options: { label: string; value: string }[] };

export type FastPath =
  | { kind: 'select'; index: number }
  | { kind: 'new_listings' }
  | { kind: 'patch'; items: { key: BriefKey; raw: string }[] }
  | { kind: 'answer'; question_id: string; value: string };

/** Lower-case, diacritic-free copy with the SAME length as `s`, so match indices map back to the original text. */
function foldSameLength(s: string): string {
  return [...s].map((ch) => {
    const f = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
    return f.length === 1 ? f : ch.toLowerCase().slice(0, 1) || ' ';
  }).join('');
}

const TAIL = String.raw`(?:\s+(?:di|nhe|nha|nhe ban|thoi|a|giup minh|voi))*\s*[.!?]*\s*$`;
const VERB = String.raw`(?:(?:doi|sua|chinh|cap nhat|tang|giam|chuyen)\s+)?`;
const ORDINAL: Record<string, number> = { nhat: 1, 'dau tien': 1, dau: 1, hai: 2, nhi: 2, ba: 3, tu: 4, nam: 5 };

const SELECT = new RegExp(String.raw`^(?:(?:minh |toi |em )?(?:chon|xem|lay|dat|book)\s+)?(?:can|cai|tin)\s+(?:(?:thu|so)\s+)?(\d{1,2}|nhat|dau tien|dau|hai|nhi|ba|tu|nam|cuoi cung|cuoi)${TAIL}`);
const NEW = new RegExp(String.raw`^(?:co\s+)?(?:can|tin|nha|phong|gi)\s+(?:nao\s+)?moi(?:\s+(?:khong|ko|k|chua|ha|hong))?${TAIL}`);

// Single-criterion edits. Group 1 is the raw value; it must be short and validated by the normalizer.
const EDITS: { key: BriefKey; re: RegExp; ok: (raw: string) => boolean }[] = [
  { key: 'budget_max_vnd', re: new RegExp(String.raw`^${VERB}(?:ngan sach|gia|budget)(?:\s+(?:len|xuong|thanh|con|la|sang))?\s+(.+?)${TAIL}`, 'd'), ok: (r) => !!parseMoney(r) },
  { key: 'areas', re: new RegExp(String.raw`^${VERB}(?:khu vuc|khu)(?:\s+(?:sang|thanh|la|qua))?\s+(.+?)${TAIL}`, 'd'), ok: (r) => !/\d{2,}\s*(tr|trieu|m2)/.test(fold(r)) },
  { key: 'bedrooms', re: new RegExp(String.raw`^${VERB}(?:(?:sang|thanh|lai|con)\s+)?(\d{1,2}\s*(?:phong ngu|pn|phong))${TAIL}`, 'd'), ok: () => true },
  { key: 'viewing_date', re: new RegExp(String.raw`^${VERB}(?:ngay xem|lich xem|ngay hen|ngay)(?:\s+(?:sang|thanh|la|qua))?\s+(.+?)${TAIL}`, 'd'), ok: (r) => !!resolveDateTime(r, new Date(0))?.date },
  { key: 'viewing_time', re: new RegExp(String.raw`^${VERB}(?:gio xem|gio hen|gio)(?:\s+(?:sang|thanh|la|qua))?\s+(.+?)${TAIL}`, 'd'), ok: (r) => { const d = resolveDateTime(r, new Date(0)); return !!(d?.time || d?.time_range) && !d?.date; } },
];
// A raw value that carries another request ("… rồi đặt lịch …") is not a single edit.
const COMPOUND = /[,;]|\b(roi|va|sau do|xong|dat lich|soan|nhan tin|tim)\b/;

/**
 * Strict, short patterns handled without the model (0 tokens). Anything else returns null and goes to nlu.
 * Never guesses: an out-of-range ordinal or an unvalidated value is null, not a best effort.
 */
export function fastPath(text: string, s: { lastResults: string[]; pendingQuestion?: PendingQuestion }): FastPath | null {
  const orig = text.normalize('NFC').trim().replace(/\s+/g, ' ');
  const f = foldSameLength(orig);

  if (s.pendingQuestion) {
    const t = fold(orig).replace(/[.!?]+$/, '').trim();
    const opt = s.pendingQuestion.options.find((o) => fold(o.label) === t || fold(o.value) === t);
    if (opt) return { kind: 'answer', question_id: s.pendingQuestion.id, value: opt.value };
  }

  const sel = SELECT.exec(f);
  if (sel) {
    const n = s.lastResults.length;
    const w = sel[1];
    const pos = /^\d+$/.test(w) ? Number(w) : w.startsWith('cuoi') ? n : ORDINAL[w];
    return pos >= 1 && pos <= n ? { kind: 'select', index: pos - 1 } : null;
  }

  if (NEW.test(f)) return { kind: 'new_listings' };

  for (const e of EDITS) {
    const m = e.re.exec(f);
    if (!m) continue;
    const [start, end] = m.indices![1]!;
    const raw = orig.slice(start, end).trim();
    if (raw.split(' ').length > 5 || COMPOUND.test(fold(raw)) || !e.ok(raw)) return null;
    let key = e.key;
    if (key === 'budget_max_vnd') { const p = parseMoney(raw)!; if (p.min !== undefined && p.max === undefined) key = 'budget_min_vnd'; }
    return { kind: 'patch', items: [{ key, raw }] };
  }
  return null;
}
