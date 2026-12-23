import { fold } from './text';

export type MoneyParse = { min?: number; max?: number; approx: boolean; raw: string };

const UNIT_VALUE: Record<string, number> = {
  trieu: 1e6, tr: 1e6, cu: 1e6, chai: 1e6, m: 1e6,
  toi: 1e9, ty: 1e9,
  k: 1e3, nghin: 1e3, ngan: 1e3,
};
// A unit must not run into a following letter ("tren", "meo", "khu") or be "m2" (area).
const UNIT = '(trieu|tr(?![a-z])|cu(?![a-z])|chai(?![a-z])|m(?![2²a-z])|toi(?![a-z])|ty(?![a-z])|k(?![a-z])|nghin|ngan)';
const NUM = '(\\d+(?:[.,]\\d+)?)';
// Fraction digits after a unit: attached ("12tr5") or space-separated at a phrase end ("1 tỏi 2").
const FRAC = '(?:(\\d{1,3})(?!\\d)|\\s(\\d{1,3})(?!\\d|\\s*[a-z]))?';
const HALF = '(\\s*ruoi)?';

const RANGE_RE = new RegExp(`${NUM}\\s*${UNIT}?\\s*(?:-|–|den|toi)\\s*${NUM}\\s*${UNIT}`);
const PLAIN_VND_RE = /(\d{1,3}(?:[.,]\d{3})+|\d{6,})\s*(?:d|dong|vnd)?(?![a-z\d])/;
const SINGLE_RE = new RegExp(`${NUM}\\s*${UNIT}${FRAC}${HALF}`);

const APPROX_BEFORE = /(khoang|tam|co|xap xi|chung)\s*$/;
const MAX_BEFORE = /(toi da|duoi|khong qua|it hon|max|<=?)\s*$/;
const MIN_BEFORE = /(tren|it nhat|toi thieu|tu|hon|>=?)\s*$/;
const MIN_AFTER = /^\s*tro len/;
const MAX_AFTER = /^\s*tro xuong/;

const num = (s: string) => Number(s.replace(',', '.'));
const unitOf = (u: string) => UNIT_VALUE[u];

function withUnit(n: string, unit: string, frac?: string, half?: string): number {
  const u = unitOf(unit);
  let v = num(n) * u;
  if (frac) v += (Number(frac) / 10 ** frac.length) * u;
  if (half) v += 0.5 * u;
  return Math.round(v);
}

function qualify(v: number, before: string, after: string, raw: string): MoneyParse {
  if (APPROX_BEFORE.test(before)) return { min: Math.round(v * 0.9), max: Math.round(v * 1.1), approx: true, raw };
  if (MIN_AFTER.test(after) || (!MAX_BEFORE.test(before) && MIN_BEFORE.test(before))) return { min: v, approx: false, raw };
  if (MAX_AFTER.test(after) || MAX_BEFORE.test(before)) return { max: v, approx: false, raw };
  return { max: v, approx: false, raw }; // a bare amount for rent means "up to"
}

/** Parse the first Vietnamese money expression in `text`. Returns null if there is none. */
export function parseMoney(text: string): MoneyParse | null {
  const t = fold(text);
  const raw = text.trim();

  const r = RANGE_RE.exec(t);
  if (r) {
    const unit2 = r[4];
    const lo = withUnit(r[1], r[2] ?? unit2);
    const hi = withUnit(r[3], unit2);
    return { min: Math.min(lo, hi), max: Math.max(lo, hi), approx: false, raw };
  }

  const s = SINGLE_RE.exec(t);
  if (s) {
    const v = withUnit(s[1], s[2], s[3] ?? s[4], s[5]);
    return qualify(v, t.slice(0, s.index), t.slice(s.index + s[0].length), raw);
  }

  const p = PLAIN_VND_RE.exec(t);
  if (p) {
    const v = Number(p[1].replace(/[.,]/g, ''));
    if (v >= 100_000) return qualify(v, t.slice(0, p.index), t.slice(p.index + p[0].length), raw);
  }
  return null;
}

const dec = (x: number) => String(Math.round(x * 100) / 100).replace('.', ',');

/** 12_000_000 → "12 triệu", 11_500_000 → "11,5 triệu", 1_200_000_000 → "1,2 tỷ". */
export function formatVnd(n: number): string {
  if (n >= 1e9) return `${dec(n / 1e9)} tỷ`;
  if (n >= 1e6) return `${dec(n / 1e6)} triệu`;
  if (n >= 1e3) return `${dec(n / 1e3)} nghìn`;
  return `${n} đ`;
}
