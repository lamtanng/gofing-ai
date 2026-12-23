import { fold } from './text';

export type DateParse = {
  date?: string; // YYYY-MM-DD (VN)
  alt_date?: string;
  time?: string; // HH:mm
  time_range?: [string, string];
  vague: boolean;
  explain: string;
};

const VN_OFFSET_MS = 7 * 3600e3; // Vietnam has no DST

const pad = (n: number) => String(n).padStart(2, '0');

/** Calendar parts of an instant as seen in Vietnam (UTC+7). weekday: 0 = Sunday … 6 = Saturday. */
export function vnParts(d: Date) {
  const x = new Date(d.getTime() + VN_OFFSET_MS);
  return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate(), weekday: x.getUTCDay(), hh: x.getUTCHours(), mm: x.getUTCMinutes() };
}

const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return ymd(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate());
}
function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
const exists = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
const monIdx = (weekday: number) => (weekday + 6) % 7; // Monday = 0 … Sunday = 6

const WD_LONG = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const WD_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const EN_DAY: Record<string, number> = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
const WD_WORD: Record<string, number> = { '2': 1, hai: 1, '3': 2, ba: 2, '4': 3, tu: 3, '5': 4, nam: 4, '6': 5, sau: 5, '7': 6, bay: 6 };

export const toVnIso = (date: string, time: string) => `${date}T${time}:00+07:00`;

/** "2026-12-19T09:00:00+07:00" → "T7 19/12 09:00" */
export function slotLabel(iso: string): string {
  const p = vnParts(new Date(iso));
  return `${WD_SHORT[p.weekday]} ${pad(p.d)}/${pad(p.m)} ${pad(p.hh)}:${pad(p.mm)}`;
}

function explainDate(date: string): string {
  const [y, m, d] = date.split('-');
  return `${WD_LONG[weekdayOf(date)]}, ${d}/${m}/${y}`;
}

type Period = 'morning' | 'noon' | 'afternoon' | 'evening';
const RANGES: Record<Period, [string, string]> = {
  morning: ['08:00', '12:00'], noon: ['11:00', '13:00'], afternoon: ['13:00', '18:00'], evening: ['18:00', '21:00'],
};

const TIME_RE = /(?<![\d.,])(\d{1,2})\s*(?:h|g|gio)\s*(\d{2})?(?![a-z\d])/;
const COLON_RE = /(?<![\d.,:])(\d{1,2}):(\d{2})(?![\d:])/; // 18:00
const HALF_RE = /(?<![\d.,])(\d{1,2})\s*(?:(?:h|g|gio)\s*)?ruoi(?![a-z])/; // 9 rưỡi
const LESS_RE = /(?<![\d.,])(\d{1,2})\s*(?:h|g|gio)\s*kem\s*(\d{1,2})(?!\d)/; // 2h kém 15

/** Hour, minutes and minutes to subtract of the first clock time in folded text. */
function clockOf(f: string): { hh: number; mm: number; less: number } | null {
  const less = LESS_RE.exec(f);
  if (less) return { hh: Number(less[1]), mm: 0, less: Number(less[2]) };
  const half = HALF_RE.exec(f);
  if (half) return { hh: Number(half[1]), mm: 30, less: 0 };
  const t = COLON_RE.exec(f) ?? TIME_RE.exec(f);
  return t ? { hh: Number(t[1]), mm: t[2] ? Number(t[2]) : 0, less: 0 } : null;
}

/**
 * "sáng" (morning) vs "sang" (to: "đổi sang thứ 3"). Without the accent it is a morning only when the whole text is
 * typed without accents and it does not follow "doi"/"chuyen", or after "buổi".
 */
export function mentionsMorning(text: string): boolean {
  if (/sáng/.test(text.toLowerCase().normalize('NFC'))) return true;
  const f = fold(text);
  if (/\bbuoi sang\b/.test(f)) return true;
  const accented = /[\u0300-\u036fđ]/.test(text.toLowerCase().normalize('NFD'));
  return !accented && /\bsang\b/.test(f) && !/\b(?:doi|chuyen)\b.*\bsang\b/.test(f);
}

/**
 * Period words. Diacritics disambiguate ("tối" evening vs "tới" to vs "tối đa" max), so check the
 * original text first; for unaccented input only accept "toi" right next to a clock time.
 */
function periodOf(lower: string, folded: string): Period | undefined {
  if (mentionsMorning(lower)) return 'morning';
  if (/trưa/.test(lower)) return 'noon';
  if (/chiều/.test(lower)) return 'afternoon';
  if (/tối(?!\s*(đa|thiểu))/.test(lower)) return 'evening';
  if (/\btrua\b/.test(folded)) return 'noon';
  if (/\bchieu\b/.test(folded)) return 'afternoon';
  if (/\d\s*(h|g|gio)\d{0,2}\s+toi\b(?!\s*(da|thieu))|\btoi\s+\d{1,2}\s*(h|g|gio)/.test(folded)) return 'evening';
  return undefined;
}

/**
 * A day (YYYY-MM-DD, +07:00) someone can mean for a viewing: today up to half a year ahead. "15/12" said on 17/12 reads
 * as next year's; for a viewing that is a slip, not a wish.
 */
export function isViewingDay(date: string, now: Date): boolean {
  const p = vnParts(now);
  const today = ymd(p.y, p.m, p.d);
  return date >= today && date <= addDays(today, 183);
}

function resolveDate(lower: string, f: string, now: Date): { date?: string; alt_date?: string; vague: boolean } {
  const p = vnParts(now);
  const today = ymd(p.y, p.m, p.d);
  const monday = addDays(today, -monIdx(p.weekday));

  if (/\bcuoi tuan\b/.test(f)) {
    const sat = monIdx(6) >= monIdx(p.weekday) ? addDays(monday, 5) : addDays(monday, 12);
    return { date: sat, alt_date: addDays(sat, 1), vague: true };
  }

  // A calendar date says more than a weekday next to it ("thứ 7 26/12"). One that does not exist (31/2) is no date at all.
  const dm = /(?<![\d/-])(\d{1,2})(?:\/(\d{1,2})(?:\/(\d{4}))?|-(\d{1,2})-(\d{4})|\s*thang\s*(\d{1,2})(?:\s*nam\s*(\d{4}))?)(?![\d/-])/.exec(f);
  if (dm) {
    const d = Number(dm[1]), m = Number(dm[2] ?? dm[4] ?? dm[6]), year = dm[3] ?? dm[5] ?? dm[7];
    const y = year ? Number(year) : ymd(p.y, m, d) < today ? p.y + 1 : p.y;
    return exists(y, m, d) ? { date: ymd(y, m, d), vague: false } : { vague: false };
  }
  const inDays = /(?<!\d)(\d{1,3})\s*ngay\s*nua\b/.exec(f);
  if (inDays) return { date: addDays(today, Number(inDays[1])), vague: false };

  const wd = /\b(?:thu\s*(2|3|4|5|6|7|hai|ba|tu|nam|sau|bay)|t([2-7])|(chu nhat|cn))\b(?:\s*(nay|tuan sau|tuan toi))?/.exec(f);
  const en = wd ? null : /\b(next\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.exec(f); // mixed-language chat
  if (wd || en) {
    const target = en ? EN_DAY[en[2]] : wd![3] ? 0 : wd![2] ? WD_WORD[wd![2]] : WD_WORD[wd![1]];
    const nextWeek = en ? !!en[1] : wd![4] === 'tuan sau' || wd![4] === 'tuan toi';
    if (nextWeek) return { date: addDays(monday, 7 + monIdx(target)), vague: false };
    if (target === p.weekday) return { date: today, alt_date: addDays(today, 7), vague: false };
    const date = monIdx(target) > monIdx(p.weekday) ? addDays(monday, monIdx(target)) : addDays(monday, 7 + monIdx(target));
    return { date, vague: false };
  }

  if (/\b(hom nay|hnay)\b/.test(f)) return { date: today, vague: false };
  if (/\bngay kia\b/.test(f) || /(^|[^\p{L}])mốt([^\p{L}]|$)/u.test(lower)) return { date: addDays(today, 2), vague: false };
  if (/\b(ngay mai|mai)\b/.test(f)) return { date: addDays(today, 1), vague: false };

  // "ngày 22": the next month (this one included) in which that day is still to come.
  const dayOnly = /\bngay\s+(\d{1,2})(?!\d)/.exec(f);
  if (dayOnly) {
    const d = Number(dayOnly[1]);
    for (let i = 0; d >= 1 && d <= 31 && i < 12; i++) {
      const y = p.y + Math.floor((p.m - 1 + i) / 12), m = ((p.m - 1 + i) % 12) + 1;
      if (exists(y, m, d) && ymd(y, m, d) >= today) return { date: ymd(y, m, d), vague: false };
    }
  }
  return { vague: false };
}

/** Resolve a Vietnamese date/time phrase relative to `now` (VN time). Returns null if none found. */
export function resolveDateTime(text: string, now: Date): DateParse | null {
  const lower = text.toLowerCase();
  const f = fold(text);
  const { date, alt_date, vague } = resolveDate(lower, f, now);
  const period = periodOf(lower, f);

  let time: string | undefined;
  const t = clockOf(f);
  if (t) {
    let { hh } = t;
    if (hh < 12 && (period === 'afternoon' || period === 'evening')) hh += 12;
    if (hh <= 2 && period === 'noon') hh += 12;
    const total = hh * 60 + t.mm - t.less;
    if (hh <= 23 && t.mm <= 59 && t.less <= 59 && total >= 0) time = `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
  }
  const time_range = !time && period ? RANGES[period] : undefined;

  if (!date && !time && !time_range) return null;

  let explain = '';
  if (date) explain = vague && alt_date ? `Cuối tuần: ${explainDate(date)} hoặc ${explainDate(alt_date)}` : explainDate(date);
  if (time) explain += `${explain ? ' ' : ''}lúc ${time}`;
  else if (time_range) explain += `${explain ? ' ' : ''}khung ${time_range[0]}–${time_range[1]}`;

  return {
    ...(date && { date }), ...(alt_date && { alt_date }), ...(time && { time }), ...(time_range && { time_range }),
    vague, explain,
  };
}
