import type { Brief, BriefKey, BudgetStatus, Listing, PetPolicy, PetWish } from '@gofind/shared/contracts';
import { vnParts } from '@gofind/shared/normalize/date';
import { matchArea } from '../geo/area';

export type Candidate = { listing: Listing; stale_price: boolean; budget_status: BudgetStatus; pet_unknown: boolean };
export type FilterOptions = { includePetUnknown?: boolean; budgetTolerance?: number };
export type Relaxation = 'pet_unknown' | 'budget_tolerance';

/** A price last updated more than this many days before `now` is unconfirmed. */
export const STALE_PRICE_DAYS = 30;
/** Fallback when nothing matches: fresh listings up to 5% over budget, labelled 'over'. */
export const BUDGET_RELAX_TOLERANCE = 0.05;
/** Pet-unknown listings are only added when strict results are fewer than this. */
export const PET_UNKNOWN_MIN_RESULTS = 3;

/** Accepted pet_policy per pet wish; null = any policy is fine. */
const PET_ACCEPT: Record<PetWish, PetPolicy[] | null> = {
  cat: ['cat_ok', 'all_ok'],
  dog: ['dog_ok', 'all_ok'],
  both: ['all_ok'],
  none: null,
};

const DAY_MS = 86_400_000;
const dayNumber = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / DAY_MS;

/** `price_updated_at` (YYYY-MM-DD…) older than 30 calendar days, counted on the +07:00 calendar of `now`. */
export function isStalePrice(priceUpdatedAt: string, now: Date): boolean {
  const [y, m, d] = priceUpdatedAt.slice(0, 10).split('-').map(Number);
  const n = vnParts(now);
  return dayNumber(n.y, n.m, n.d) - dayNumber(y, m, d) > STALE_PRICE_DAYS;
}

/** Value of a criterion that may be used for search (any status except missing). */
function value(brief: Brief, key: BriefKey): unknown {
  const c = brief[key];
  return c && c.status !== 'missing' && c.value != null ? c.value : undefined;
}
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

type Criteria = { areas: string[]; bedrooms?: number; max?: number; sizeMin?: number; petAccept: PetPolicy[] | null };

/** The hard search criteria of a brief, normalized. */
export function criteria(brief: Brief): Criteria {
  const a = value(brief, 'areas');
  const areas = (Array.isArray(a) ? a : typeof a === 'string' ? [a] : []).filter((x): x is string => typeof x === 'string' && x.trim() !== '');
  const pet = value(brief, 'pet');
  return {
    areas,
    bedrooms: num(value(brief, 'bedrooms')),
    max: num(value(brief, 'budget_max_vnd')),
    sizeMin: num(value(brief, 'size_min_m2')),
    petAccept: typeof pet === 'string' && pet in PET_ACCEPT ? PET_ACCEPT[pet as PetWish] : null,
  };
}

/**
 * Hard filters from the brief: active, area, bedrooms, size, pet, budget.
 * Stale prices are kept only when ≤ max and are never 'within'. Budget min is not a filter.
 */
export function filterListings(ls: Listing[], brief: Brief, now: Date, opts: FilterOptions = {}): Candidate[] {
  const c = criteria(brief);
  const tol = opts.budgetTolerance ?? 0;
  const out: Candidate[] = [];
  for (const l of ls) {
    if (l.status.trim().toLowerCase() !== 'active') continue;
    if (c.areas.length && !matchArea(l.area, c.areas)) continue;
    if (c.bedrooms !== undefined && l.bedrooms !== c.bedrooms) continue;
    if (c.sizeMin !== undefined && l.size_m2 < c.sizeMin) continue;

    let pet_unknown = false;
    if (c.petAccept && !c.petAccept.includes(l.pet_policy)) {
      if (l.pet_policy !== 'unknown' || !opts.includePetUnknown) continue;
      pet_unknown = true;
    }

    const stale_price = isStalePrice(l.price_updated_at, now);
    let budget_status: BudgetStatus;
    if (stale_price) {
      if (c.max !== undefined && l.price_vnd > c.max) continue;
      budget_status = 'unconfirmed';
    } else if (c.max === undefined) {
      budget_status = 'unconfirmed'; // no budget given: nothing to be within
    } else if (l.price_vnd <= c.max) {
      budget_status = 'within';
    } else if (l.price_vnd <= c.max * (1 + tol)) {
      budget_status = 'over';
    } else continue;

    out.push({ listing: l, stale_price, budget_status, pet_unknown });
  }
  return out;
}

/**
 * Strict filter, then the design's labelled relaxations:
 * pet 'unknown' added when fewer than 3 results (user has a pet), then budget +5% when still nothing.
 */
export function filterWithFallback(ls: Listing[], brief: Brief, now: Date): { candidates: Candidate[]; relaxed: Relaxation[] } {
  const c = criteria(brief);
  const petRelevant = c.petAccept !== null;
  const hasBudget = c.max !== undefined;
  const relaxed: Relaxation[] = [];
  let candidates = filterListings(ls, brief, now);

  if (petRelevant && candidates.length < PET_UNKNOWN_MIN_RESULTS) {
    const more = filterListings(ls, brief, now, { includePetUnknown: true });
    if (more.length > candidates.length) { candidates = more; relaxed.push('pet_unknown'); }
  }
  if (candidates.length === 0 && hasBudget) {
    const more = filterListings(ls, brief, now, { includePetUnknown: petRelevant, budgetTolerance: BUDGET_RELAX_TOLERANCE });
    if (more.length) {
      candidates = more;
      relaxed.push('budget_tolerance');
      if (more.some((x) => x.pet_unknown) && !relaxed.includes('pet_unknown')) relaxed.unshift('pet_unknown');
    }
  }
  return { candidates, relaxed };
}
