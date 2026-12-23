import type { Place } from '@gofind/shared/contracts';
import { estimateRoute } from '../geo/distance';
import type { Candidate } from './filter';

export type Ranked = Candidate & { score: number; parts: Record<string, number>; distance?: { km: number; minutes: number; place_id: string } };

/** Published weights (design §17.3). */
export const WEIGHTS_WITH_LANDMARK = { price: 0.40, dist: 0.30, size: 0.15, fresh: 0.15 } as const;
export const WEIGHTS_NO_LANDMARK = { price: 0.55, size: 0.25, fresh: 0.20 } as const;
export const PENALTIES = { stale: -0.15, pet_unknown: -0.20 } as const;

const round4 = (x: number) => Math.round(x * 1e4) / 1e4 + 0; // + 0 turns -0 into 0

/** Min-max into [0,1]; all-equal (incl. a single candidate) → 1. */
function minMax(values: number[], higherIsBetter: boolean): number[] {
  const lo = Math.min(...values), hi = Math.max(...values);
  if (hi === lo) return values.map(() => 1);
  return values.map((v) => (higherIsBetter ? v - lo : hi - v) / (hi - lo));
}

const time = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
};

/**
 * Score = weighted min-max parts + penalties. Sorted by score desc, then lower price, then id.
 * `parts` holds every term (weights not applied to the 0..1 parts; penalties as their negative value).
 */
export function rankCandidates(cs: Candidate[], landmark?: Place): Ranked[] {
  if (!cs.length) return [];
  const routes = landmark ? cs.map((c) => estimateRoute(c.listing, landmark)) : undefined;
  const sPrice = minMax(cs.map((c) => c.listing.price_vnd), false);
  const sSize = minMax(cs.map((c) => c.listing.size_m2), true);
  const sFresh = minMax(cs.map((c) => time(c.listing.posted_at)), true);
  const sDist = routes ? minMax(routes.map((r) => r.km), false) : undefined;

  const ranked = cs.map((c, i): Ranked => {
    const stale = c.stale_price ? PENALTIES.stale : 0;
    const pet = c.pet_unknown ? PENALTIES.pet_unknown : 0;
    let score: number;
    let parts: Record<string, number>;
    if (sDist && routes && landmark) {
      const w = WEIGHTS_WITH_LANDMARK;
      score = w.price * sPrice[i] + w.dist * sDist[i] + w.size * sSize[i] + w.fresh * sFresh[i];
      parts = { price: sPrice[i], dist: sDist[i], size: sSize[i], fresh: sFresh[i] };
    } else {
      const w = WEIGHTS_NO_LANDMARK;
      score = w.price * sPrice[i] + w.size * sSize[i] + w.fresh * sFresh[i];
      parts = { price: sPrice[i], size: sSize[i], fresh: sFresh[i] };
    }
    parts = Object.fromEntries(Object.entries({ ...parts, stale, pet_unknown: pet }).map(([k, v]) => [k, round4(v)]));
    const r: Ranked = { ...c, score: round4(score + stale + pet), parts };
    if (routes && landmark) r.distance = { ...routes[i], place_id: landmark.id };
    return r;
  });

  return ranked.sort((a, b) =>
    b.score - a.score || a.listing.price_vnd - b.listing.price_vnd || (a.listing.id < b.listing.id ? -1 : a.listing.id > b.listing.id ? 1 : 0));
}
