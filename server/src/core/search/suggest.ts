import type { Brief, BriefKey, Listing } from '@gofind/shared/contracts';
import { applyPatch, removeCriterion } from '../brief/stateMachine';
import { matchArea, normalizeArea } from '../geo/area';
import { criteria, filterWithFallback } from './filter';

/** value null = drop the criterion. */
export type Change = { key: BriefKey; value: unknown };
export type Suggestion = { changes: Change[]; count: number };

const MAX_SUGGESTIONS = 5;
const BUDGET_STEP = 500_000;

/** The user picks a suggestion: its values become confirmed, like any other quick reply. */
export function applyChanges(brief: Brief, changes: Change[], now: Date): Brief {
  return changes.reduce((b, { key, value }) => (value === null ? removeCriterion(b, key)
    : applyPatch(b, [{ key, value, mode: 'explicit', source: 'quick_reply' }], now).brief), brief);
}

/**
 * Nothing matches → the smallest changes to the brief that do have results (spec §8.4: 0 results → ask to relax).
 * For each active listing, the changes it would need; only those with the fewest changes are kept, and every one is
 * counted with the real search, so a suggestion never leads to another empty list. Changes that keep the wanted
 * area come first, then other areas by number of listings.
 */
export function suggestChanges(
  ls: Listing[], brief: Brief, now: Date,
  count: (b: Brief) => number = (b) => filterWithFallback(ls, b, now).candidates.length,
): Suggestion[] {
  if (count(brief) > 0) return [];
  const c = criteria(brief);
  const needs = ls.filter((l) => l.status.trim().toLowerCase() === 'active').map((l) => {
    const changes: Change[] = [];
    if (c.areas.length && !matchArea(l.area, c.areas)) changes.push({ key: 'areas', value: [normalizeArea(l.area) ?? l.area] });
    if (c.max !== undefined && l.price_vnd > c.max) changes.push({ key: 'budget_max_vnd', value: Math.ceil(l.price_vnd / BUDGET_STEP) * BUDGET_STEP });
    if (c.bedrooms !== undefined && l.bedrooms !== c.bedrooms) changes.push({ key: 'bedrooms', value: l.bedrooms });
    if (c.petAccept && l.pet_policy !== 'unknown' && !c.petAccept.includes(l.pet_policy)) changes.push({ key: 'pet', value: null });
    if (c.sizeMin !== undefined && l.size_m2 < c.sizeMin) changes.push({ key: 'size_min_m2', value: null });
    return { changes, cost: [Math.abs(l.bedrooms - (c.bedrooms ?? l.bedrooms)), l.price_vnd] as const };
  }).filter((n) => n.changes.length);

  const fewest = Math.min(...needs.map((n) => n.changes.length));
  const best = new Map<string, (typeof needs)[number]>(); // one per set of criteria (and area): nearest bedrooms, then lowest price
  for (const n of needs.filter((x) => x.changes.length === fewest)) {
    const id = n.changes.map((x) => (x.key === 'areas' ? `areas:${String(x.value)}` : x.key)).join('+');
    const cur = best.get(id);
    if (!cur || n.cost[0] < cur.cost[0] || (n.cost[0] === cur.cost[0] && n.cost[1] < cur.cost[1])) best.set(id, n);
  }
  const movesArea = (s: Suggestion) => Number(s.changes.some((x) => x.key === 'areas'));
  return [...best.values()]
    .map(({ changes }) => ({ changes, count: count(applyChanges(brief, changes, now)) }))
    .filter((s) => s.count > 0)
    .sort((a, b) => movesArea(a) - movesArea(b) || b.count - a.count)
    .slice(0, MAX_SUGGESTIONS);
}
