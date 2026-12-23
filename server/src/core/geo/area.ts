import type { Place } from '@gofind/shared/contracts';
import { fold } from '@gofind/shared/normalize/text';

/**
 * The 24 HCMC districts (canonical display names). Quận 2 and Quận 9 are kept as their own areas
 * because listing data still uses those names after the 2021 merge into TP Thủ Đức.
 */
const NUMBERED = Array.from({ length: 12 }, (_, i) => `Quận ${i + 1}`);
const NAMED = [
  'Bình Thạnh', 'Phú Nhuận', 'Gò Vấp', 'Tân Bình', 'Tân Phú', 'Bình Tân', 'Thủ Đức',
  'Củ Chi', 'Hóc Môn', 'Bình Chánh', 'Nhà Bè', 'Cần Giờ',
] as const;
export const AREAS: readonly string[] = [...NUMBERED, ...NAMED];

/** Short forms. Accepted alone only when the whole value is the abbreviation, or in a sentence after "q."/"quận". */
const ABBR: Record<string, string> = { bt: 'Bình Thạnh', pn: 'Phú Nhuận', gv: 'Gò Vấp', tb: 'Tân Bình', td: 'Thủ Đức' };

/** Folded name → canonical. */
const BY_FOLDED: Record<string, string> = Object.fromEntries(NAMED.map((n) => [fold(n), n]));

/** fold + punctuation → space, so "Q.1", "q. 1", "q 1" all look alike. */
function clean(s: string): string {
  return fold(s).replace(/[^a-z0-9]+/g, ' ').trim();
}

const CITY = /\b(thanh pho ho chi minh|tp ho chi minh|tp hcm|tphcm|hcm|ho chi minh|sai gon|saigon|viet nam)\b/g;
const NAMED_PREFIX = /^(?:quan|q|huyen|h|thanh pho|tp)\s+/;
const NUMBERED_WHOLE = /^(?:quan|q|district)\s*0?(\d{1,2})$/;

function stripCity(s: string): string {
  return s.replace(CITY, ' ').replace(/\s+/g, ' ').trim();
}

/** Whole value is exactly one district (any spelling) → canonical name; otherwise null. */
function wholeArea(text: string): string | null {
  const s = stripCity(clean(text));
  if (!s) return null;
  const num = NUMBERED_WHOLE.exec(s);
  if (num) {
    const n = Number(num[1]);
    return n >= 1 && n <= 12 ? `Quận ${n}` : null;
  }
  const bare = s.replace(NAMED_PREFIX, '');
  return BY_FOLDED[bare] ?? ABBR[bare] ?? null;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NAMES_ALT = Object.keys(BY_FOLDED).sort((a, b) => b.length - a.length).map(escape).join('|');
// One left-to-right, non-overlapping scan: "tan binh tan phu" yields Tân Bình, Tân Phú (never Bình Tân).
const IN_TEXT = new RegExp(
  `(?<![a-z0-9])(?:(?:quan|q|district)\\s*0?(1[0-2]|[1-9])(?!\\d)` +
    `|(?:quan|q)\\s*(${Object.keys(ABBR).join('|')})(?![a-z0-9])` +
    `|(${NAMES_ALT})(?![a-z0-9]))`,
  'g',
);

/** All districts mentioned in free text, in order of first appearance, without duplicates. */
export function findAreasInText(text: string): string[] {
  const out: string[] = [];
  for (const m of clean(text).matchAll(IN_TEXT)) {
    const area = m[1] ? `Quận ${Number(m[1])}` : m[2] ? ABBR[m[2]] : BY_FOLDED[m[3]];
    if (area && !out.includes(area)) out.push(area);
  }
  return out;
}

/** One letter added, dropped or changed. */
export function oneLetterApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const [x, y] = a.length >= b.length ? [a, b] : [b, a];
  return x.slice(i + 1) === y.slice(x.length === y.length ? i + 1 : i);
}

/** Squeezed spellings of a named district: "binhthanh", "bthanh", and the short forms. */
const SQUEEZED: Record<string, string> = Object.fromEntries([
  ...Object.entries(BY_FOLDED).flatMap(([f, name]) => { const [a, b] = f.split(' '); return [[a + b, name], [a[0] + b, name]]; }),
  ...Object.entries(ABBR),
]);
/** Long enough that one wrong letter still points at one district ("phu nhan"); "cu chi" is one letter from everyday words. */
const FUZZY = Object.keys(BY_FOLDED).filter((f) => f.length >= 8);

/**
 * Districts written one letter off ("phú nhận"), squeezed together ("govap", "bthạnh") or as initials ("pn"). Only for
 * words already known to be about an area (the model's area span): in free text "bt" or "pn" mean other things.
 * Never picks between two districts.
 */
export function guessAreas(text: string): string[] {
  const ws = clean(text).split(' ').filter(Boolean);
  const out: string[] = [];
  const add = (a: string) => { if (!out.includes(a)) out.push(a); };
  for (let i = 0; i < ws.length; i++) {
    const pair = i + 1 < ws.length ? `${ws[i]} ${ws[i + 1]}` : '';
    const near = BY_FOLDED[pair] ? [pair] : FUZZY.filter((f) => f[0] === pair[0] && f.split(' ')[1][0] === ws[i + 1]?.[0] && oneLetterApart(pair, f));
    if (near.length === 1) { add(BY_FOLDED[near[0]]); i++; continue; }
    if (/^\d+$/.test(ws[i - 1] ?? '')) continue; // "2 pn" counts bedrooms
    if (SQUEEZED[ws[i]]) add(SQUEEZED[ws[i]]);
  }
  return out;
}

/** Canonical district name for a value such as "Q. Bình Thạnh", "binh thanh", "q1", "PN"; null when not a known district. */
export function normalizeArea(text: string): string | null {
  return wholeArea(text) ?? findAreasInText(text)[0] ?? null;
}

/** Comparison key: canonical name when known, else the folded text (areas outside the table still match themselves). */
function areaKey(text: string): string | null {
  const known = normalizeArea(text);
  if (known) return known;
  const s = stripCity(clean(text)).replace(NAMED_PREFIX, '');
  return s ? `~${s}` : null;
}

/** Does a listing's `area` (spelled however the data spells it) belong to one of the wanted areas? */
export function matchArea(listingArea: string, wanted: string[]): boolean {
  const k = areaKey(listingArea);
  return k !== null && wanted.some((w) => areaKey(w) === k);
}

const PREPOSITION = /^(?:(?:gan|toi|den|o|tai)\s+)+/;

/**
 * Map a place phrase to a known place by exact name/alias (after folding), or by the same district spelled differently.
 * Never guesses: anything else is `no_data`.
 */
export function resolvePlace(raw: string, places: Place[]): { place_id: string } | { no_data: true; raw: string } {
  const c = clean(raw);
  const q = c.replace(PREPOSITION, '') || c;
  if (q) {
    const qArea = wholeArea(q);
    for (const p of places) {
      for (const label of [p.name, ...p.aliases]) {
        const l = clean(label);
        if (l && (l === q || (qArea !== null && wholeArea(l) === qArea))) return { place_id: p.id };
      }
    }
  }
  return { no_data: true, raw };
}
