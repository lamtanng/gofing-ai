import type { BriefKey } from '@gofind/shared/contracts';
import { parseMoney } from '@gofind/shared/normalize/money';
import { resolveDateTime } from '@gofind/shared/normalize/date';
import { fold } from '@gofind/shared/normalize/text';
import { findAreasInText } from '../geo/area';
import { canonicalText, foldSameLength } from './spans';

/** Structural subset of Task 11's Question: all the fast path needs. */
export type PendingQuestion = { id: string; options: { label: string; value: string }[] };

export type FastPath =
  | { kind: 'select'; index: number }
  | { kind: 'new_listings' }
  | { kind: 'patch'; items: { key: BriefKey; raw: string }[] }
  | { kind: 'answer'; question_id: string; value: string };

const TAIL = String.raw`(?:\s+(?:di|nhe|nha|nhe ban|thoi|a|giup minh|voi))*\s*[.!?]*\s*$`;
const VERB = String.raw`(?:(?:doi|sua|chinh|cap nhat|tang|giam|chuyen)\s+)?`;
const ORDINAL: Record<string, number> = { nhat: 1, 'dau tien': 1, dau: 1, hai: 2, nhi: 2, ba: 3, tu: 4, nam: 5 };

const SELECT = new RegExp(String.raw`^(?:(?:minh |toi |em )?(?:chon|xem|lay|dat|book)\s+)?(?:can|cai|tin)\s+(?:(?:thu|so)\s+)?(\d{1,2}|nhat|dau tien|dau|hai|nhi|ba|tu|nam|cuoi cung|cuoi)${TAIL}`);
const NEW = new RegExp(String.raw`^(?:co\s+)?(?:can|tin|nha|phong|gi)\s+(?:nao\s+)?moi(?:\s+(?:khong|ko|k|chua|ha|hong))?${TAIL}`);

/** "có căn mới chưa bạn", "hôm nay có gì mới không": a question about new listings, however it is worded. */
export function asksForNew(text: string): boolean {
  const f = fold(text);
  return /\b(?:co|con)\s+(?:them\s+)?(?:can|tin|nha|phong|gi|cai)\s+(?:nao\s+|gi\s+)?moi\b/.test(f) && /\b(?:khong|ko|k|chua|ha|hong|nua)\b|\?/.test(f);
}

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
// A value that asks ("22/12 còn giờ nào", "thứ 7 có xem được không") is a question, not an edit: the model reads it.
const ASKS = /\b(?:con|co)\b.*\b(?:khong|ko|k|nao|chua|gi)\b/;

/**
 * Strict, short patterns handled without the model (0 tokens). Anything else returns null and goes to nlu.
 * Never guesses: an out-of-range ordinal or an unvalidated value is null, not a best effort.
 */
export function fastPath(text: string, s: { lastResults: string[]; pendingQuestion?: PendingQuestion }): FastPath | null {
  const orig = canonicalText(text);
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

  // Short, and naming no criterion of its own (those go to nlu): answered from the saved brief with 0 tokens.
  if (NEW.test(f) || (asksForNew(orig) && orig.split(' ').length <= 10 && !/\d/.test(orig) && !findAreasInText(orig).length)) return { kind: 'new_listings' };

  for (const e of EDITS) {
    const m = e.re.exec(f);
    if (!m) continue;
    const [start, end] = m.indices![1]!;
    const raw = orig.slice(start, end).trim();
    if (raw.split(' ').length > 5 || COMPOUND.test(fold(raw)) || ASKS.test(fold(raw)) || !e.ok(raw)) return null;
    let key = e.key;
    if (key === 'budget_max_vnd') { const p = parseMoney(raw)!; if (p.min !== undefined && p.max === undefined) key = 'budget_min_vnd'; }
    return { kind: 'patch', items: [{ key, raw }] };
  }
  return null;
}

const DEPOSIT = /\b(?:dat coc|tien coc|coc truoc|coc giu|chuyen coc|giu cho bang coc)\b/;
const PRICE_OFFER = /\b(?:tra gia|thuong luong|mac ca|ep gia|giam gia|de nghi gia|xin bot|bot gia)\b|\bchu (?:nha|tro)\b.*\b(?:bot|giam)\b/;

/**
 * Deposit / price-offer requests (financial_legal tier, spec §5.3): always blocked, so they are caught in code
 * before nlu — 0 tokens, and a price offer is never misread as a budget change.
 */
export function detectFinancial(text: string): 'deposit' | 'price_offer' | null {
  const f = fold(text).toLowerCase();
  return DEPOSIT.test(f) ? 'deposit' : PRICE_OFFER.test(f) ? 'price_offer' : null;
}
