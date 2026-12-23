import { BRIEF_KEYS, type Brief, type BriefKey } from '@gofind/shared/contracts';

export const REQUIRED_FOR_SEARCH: BriefKey[] = ['areas', 'budget_max_vnd', 'bedrooms'];
export const REQUIRED_FOR_BOOK: BriefKey[] = ['viewing_date', 'viewing_time'];

/**
 * Spec §6.1 kinds, plus `stale_criterion` (spec §4.2: a stale criterion is still used but re-confirmed with one question).
 * Order = priority (spec §6.2); stale is asked only when nothing else is open.
 */
export const AMBIGUITY_PRIORITY = ['conflict', 'missing_required', 'unclear_reference', 'vague_intent', 'vague_value', 'stale_criterion'] as const;
export type AmbiguityKind = (typeof AMBIGUITY_PRIORITY)[number];
export type Ambiguity = { kind: AmbiguityKind; key?: string; raw?: string };

export type DetectInput = {
  brief: Brief;
  /** required keys of the next step: REQUIRED_FOR_SEARCH or REQUIRED_FOR_BOOK */
  required: BriefKey[];
  /** references the fast-path / nlu could not resolve against last_results ("căn thứ 5") */
  unresolvedRefs: string[];
  lastResultsCount: number;
  /** vague values from money/date normalizers or nlu flags */
  vague: { key: string; raw: string }[];
  intentUnknown: boolean;
};

function hasValue(brief: Brief, key: BriefKey): boolean {
  const c = brief[key];
  if (!c || c.status === 'missing' || c.value === null || c.value === undefined) return false;
  return !(Array.isArray(c.value) && c.value.length === 0);
}

/** Rule-based detection (spec §6.1). Output is sorted by priority; within a kind, BRIEF_KEYS / input order. */
export function detectAmbiguities(i: DetectInput): Ambiguity[] {
  const out: Ambiguity[] = [];
  for (const key of BRIEF_KEYS) if (i.brief[key]?.pending_conflict) out.push({ kind: 'conflict', key });
  for (const key of i.required) {
    if (hasValue(i.brief, key)) continue;
    if (key === 'areas' && hasValue(i.brief, 'landmark')) continue; // spec §4.2: areas "hoặc landmark"
    out.push({ kind: 'missing_required', key });
  }
  for (const raw of i.unresolvedRefs) out.push({ kind: 'unclear_reference', raw });
  if (i.intentUnknown) out.push({ kind: 'vague_intent' });
  for (const v of i.vague) out.push({ kind: 'vague_value', key: v.key, raw: v.raw });
  for (const key of BRIEF_KEYS) if (i.brief[key]?.status === 'stale' && !i.brief[key]?.pending_conflict) out.push({ kind: 'stale_criterion', key });
  return out;
}
