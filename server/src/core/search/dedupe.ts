import type { Listing } from '@gofind/shared/contracts';
import { fold } from '@gofind/shared/normalize/text';

export type DedupeGroup = {
  representative_id: string;
  merged_ids: string[];
  price_range?: [number, number];
  price_history: { id: string; price_vnd: number; price_updated_at: string }[];
};
export type DedupeResult = { groups: DedupeGroup[]; maybe_dups: [string, string][] };

/** Thresholds (design §18.3): auto-merge only at high confidence; partial match is only labelled. */
export const MERGE_MAX_M = 30;
export const MERGE_MAX_SIZE = 0.03;
export const MAYBE_MAX_M = 100;
export const MAYBE_MAX_SIZE = 0.1;

// ---- unit identifiers (floor / unit code / block) ----

// Pure-digit unit codes must not be a room count, size or price: "căn hộ 2 phòng ngủ", "căn 2 PN", "căn 60 m2".
const NOT_A_CODE = String.raw`(?!\s*(?:pn|phong|p|br|wc|ve sinh|m2|m|ngu|tr|trieu|k|nguoi)\b)`;
const UNIT_CODE = String.raw`(?:[a-z]{1,2}[.\-]?\d{1,4}(?:[.\-]\d{1,4})?[a-z]?|\d{1,4}[a-z]?(?:[.\-]\d{1,4})?${NOT_A_CODE})`;
const TOKEN_RES: { kind: string; re: RegExp; canon: (m: RegExpMatchArray) => string }[] = [
  { kind: 'tầng', re: /\b(?:tang|lau|floor)\s+(\d{1,3})\b/g, canon: (m) => `tầng ${Number(m[1])}` },
  {
    kind: 'căn',
    re: new RegExp(String.raw`\b(?:can(?: ho)?|phong|unit|apt)\s+(?:so\s+)?(${UNIT_CODE})(?![\w])`, 'g'),
    canon: (m) => `căn ${m[1]}`,
  },
  { kind: 'block', re: /\b(?:block|blok|toa|thap|tower)\s+([a-z]\d{0,2})\b/g, canon: (m) => `block ${m[1]}` },
];

/** Unit identifiers written in free text, canonical and in order of appearance: 'Căn A12, lầu 3' → ['căn a12', 'tầng 3']. */
export function unitTokens(text: string): string[] {
  const f = fold(text);
  const found: { at: number; tok: string }[] = [];
  for (const { re, canon } of TOKEN_RES) for (const m of f.matchAll(re)) found.push({ at: m.index!, tok: canon(m) });
  found.sort((a, b) => a.at - b.at);
  return [...new Set(found.map((x) => x.tok))];
}

const kindOf = (tok: string) => tok.slice(0, tok.indexOf(' '));

/** Two listings name contradicting units if, for some kind (floor, unit code, block), both state it and differ. */
function unitsConflict(a: string[], b: string[]): boolean {
  for (const { kind } of TOKEN_RES) {
    const sa = new Set(a.filter((t) => kindOf(t) === kind));
    const sb = new Set(b.filter((t) => kindOf(t) === kind));
    if (sa.size && sb.size && (sa.size !== sb.size || [...sa].some((t) => !sb.has(t)))) return true;
  }
  return false;
}

// ---- pair scoring ----

function meters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Relative size gap against the smaller unit (the stricter reading). */
const sizeGap = (a: number, b: number) => Math.abs(a - b) / Math.min(a, b);

type Level = 'merge' | 'maybe' | 'none';

const time = (s: string) => {
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
};
/** >0 when `a` is more recent than `b`. Unparseable dates fall back to string order. */
function newer(a: string, b: string): number {
  const ta = time(a);
  const tb = time(b);
  if (ta !== null && tb !== null) return ta - tb;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Merge only at high confidence: same owner (owner_id or a shared phone hash), < 30 m, same bedrooms,
 * size within 3%, and no contradicting unit identifiers. Partial match (< 100 m, size within 10%) → maybe_dups.
 * Different bedrooms or contradicting floor/unit code/block → neither merged nor labelled.
 */
export function dedupeListings(ls: Listing[], hashesOf: (id: string) => string[]): DedupeResult {
  const items = [...ls].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const n = items.length;
  const hashes = items.map((l) => new Set(hashesOf(l.id)));
  const tokens = items.map((l) => unitTokens(`${l.title} ${l.address_hint} ${l.description}`));

  const vetoed = (i: number, j: number) =>
    items[i]!.bedrooms !== items[j]!.bedrooms || unitsConflict(tokens[i]!, tokens[j]!);
  const sameOwner = (i: number, j: number) =>
    items[i]!.contact.owner_id === items[j]!.contact.owner_id || [...hashes[i]!].some((h) => hashes[j]!.has(h));

  const level = (i: number, j: number): { level: Level; m: number } => {
    if (vetoed(i, j) || !sameOwner(i, j)) return { level: 'none', m: Infinity };
    const a = items[i]!;
    const b = items[j]!;
    const m = meters(a, b);
    const gap = sizeGap(a.size_m2, b.size_m2);
    if (m < MERGE_MAX_M && gap <= MERGE_MAX_SIZE) return { level: 'merge', m };
    if (m < MAYBE_MAX_M && gap <= MAYBE_MAX_SIZE) return { level: 'maybe', m };
    return { level: 'none', m };
  };

  const merges: { i: number; j: number; m: number }[] = [];
  const maybes: { i: number; j: number }[] = [];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const r = level(i, j);
      if (r.level === 'merge') merges.push({ i, j, m: r.m });
      else if (r.level === 'maybe') maybes.push({ i, j });
    }

  // Union-find, closest pairs first. Two clusters join only if no cross pair is vetoed, so a chain
  // "tầng 5 ~ (no floor) ~ tầng 12" can never put floors 5 and 12 in one group.
  const parent = items.map((_, i) => i);
  const members = items.map((_, i) => [i]);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x]!)));
  merges.sort((a, b) => a.m - b.m || a.i - b.i || a.j - b.j);
  for (const { i, j } of merges) {
    const ri = find(i);
    const rj = find(j);
    if (ri === rj) continue;
    if (members[ri]!.some((x) => members[rj]!.some((y) => vetoed(x, y)))) {
      maybes.push({ i, j }); // strong match blocked by the cluster: still worth a "có thể trùng" label
      continue;
    }
    const [keep, drop] = ri < rj ? [ri, rj] : [rj, ri];
    parent[drop] = keep;
    members[keep] = [...members[keep]!, ...members[drop]!];
    members[drop] = [];
  }

  const repOf = new Map<number, number>();
  const groups: DedupeGroup[] = [];
  for (let r = 0; r < n; r++) {
    const mem = members[r]!;
    if (find(r) !== r) continue;
    const rep = mem.reduce((best, x) => {
      const a = items[x]!;
      const b = items[best]!;
      const d = newer(a.price_updated_at, b.price_updated_at) || newer(a.posted_at, b.posted_at);
      return d > 0 || (d === 0 && x < best) ? x : best;
    });
    for (const x of mem) repOf.set(x, rep);
    if (mem.length < 2) continue;
    const ls = mem.map((x) => items[x]!);
    const prices = ls.map((l) => l.price_vnd);
    const lo = Math.min(...prices);
    const hi = Math.max(...prices);
    groups.push({
      representative_id: items[rep]!.id,
      merged_ids: ls.map((l) => l.id).sort(),
      ...(lo !== hi ? { price_range: [lo, hi] as [number, number] } : {}),
      price_history: ls
        .map((l) => ({ id: l.id, price_vnd: l.price_vnd, price_updated_at: l.price_updated_at }))
        .sort((a, b) => newer(a.price_updated_at, b.price_updated_at) || (a.id < b.id ? -1 : 1)),
    });
  }
  groups.sort((a, b) => (a.representative_id < b.representative_id ? -1 : 1));

  // Labels point at what is shown (representatives); never a group with itself, never a vetoed pair.
  const seen = new Set<string>();
  const maybe_dups: [string, string][] = [];
  for (const { i, j } of maybes) {
    const a = repOf.get(i)!;
    const b = repOf.get(j)!;
    if (a === b || vetoed(a, b)) continue;
    const pair = [items[a]!.id, items[b]!.id].sort() as [string, string];
    const key = pair.join('|');
    if (!seen.has(key)) seen.add(key), maybe_dups.push(pair);
  }
  maybe_dups.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0));
  return { groups, maybe_dups };
}
