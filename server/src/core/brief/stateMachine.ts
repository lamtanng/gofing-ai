import type { Brief, BriefCriterion, BriefKey, BriefPatchItem } from '@gofind/shared/contracts';

/** A confirmed criterion becomes stale when `confirmed_at` is strictly older than this (spec §4.2, §18). */
export const STALE_AFTER_MS = 14 * 86400e3;

/** Sources where the user picked the value in a UI control that showed the current state: overwrite, never conflict. */
const DIRECT_SOURCES = new Set(['brief_editor', 'quick_reply']);

/** Value equality; arrays (areas) compare as sets so order does not create a fake conflict. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    const sa = a.map((x) => JSON.stringify(x)).sort();
    const sb = b.map((x) => JSON.stringify(x)).sort();
    return sa.every((x, i) => x === sb[i]);
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

function withoutPending(c: BriefCriterion): BriefCriterion {
  const { pending_conflict: _drop, ...rest } = c;
  return rest;
}

function confirmedFrom(it: BriefPatchItem, at: string): BriefCriterion {
  const c: BriefCriterion = { key: it.key, value: it.value, status: 'confirmed', source: it.source, confirmed_at: at, updated_at: at };
  if (it.raw !== undefined) c.raw = it.raw;
  return c;
}

function inferredFrom(it: BriefPatchItem, at: string): BriefCriterion {
  const c: BriefCriterion = { key: it.key, value: it.value, status: 'inferred', source: it.source, updated_at: at };
  if (it.raw !== undefined) c.raw = it.raw;
  return c;
}

type Step = { next?: BriefCriterion; conflict?: boolean; replaced?: boolean };

/** One transition of spec §4.2. `next` undefined = no change. */
function step(cur: BriefCriterion | undefined, it: BriefPatchItem, at: string): Step {
  const explicit = it.mode === 'explicit';
  if (!cur || cur.status === 'missing') return { next: explicit ? confirmedFrom(it, at) : inferredFrom(it, at) };

  if (cur.status === 'inferred') {
    if (explicit) return { next: confirmedFrom(it, at) };
    return sameValue(cur.value, it.value) ? {} : { next: inferredFrom(it, at) };
  }

  // confirmed or stale: an inferred value never touches it (inferred is only an assumption).
  if (!explicit) return {};
  const same = sameValue(cur.value, it.value);
  if (cur.status === 'stale') return { next: same ? { ...withoutPending(cur), status: 'confirmed', confirmed_at: at, updated_at: at } : confirmedFrom(it, at), replaced: !same };

  // confirmed
  if (same) return cur.pending_conflict ? { next: { ...withoutPending(cur), confirmed_at: at, updated_at: at } } : {};
  if (!it.guess || DIRECT_SOURCES.has(it.source)) return { next: confirmedFrom(it, at), replaced: true };
  const pending: NonNullable<BriefCriterion['pending_conflict']> = { value: it.value, at };
  if (it.raw !== undefined) pending.raw = it.raw;
  if (it.alt !== undefined) pending.alt = it.alt;
  const unchanged = cur.pending_conflict && sameValue(cur.pending_conflict.value, it.value) && sameValue(cur.pending_conflict.alt, it.alt);
  return { next: unchanged ? undefined : { ...cur, pending_conflict: pending }, conflict: true };
}

export type Replaced = { key: BriefKey; from: unknown };

/**
 * Apply normalized patch items. Rules (spec §4.2):
 * - missing → confirmed (explicit) / inferred (inferred)
 * - inferred → confirmed only by an explicit value; inferred repeated stays inferred
 * - confirmed + different explicit value → the value stated last wins; the old one is returned in `replaced`, so the reply can
 *   name both and offer it back
 * - confirmed + different `guess` → kept, new value goes to `pending_conflict` (asked first)
 * - stale + explicit value → confirmed again (fresh statement)
 * `replaced` leaves out values picked in a control (Brief editor, quick reply): the user saw the old one there.
 */
export function applyPatch(brief: Brief, items: BriefPatchItem[], now: Date): { brief: Brief; changed: BriefKey[]; conflicts: BriefKey[]; replaced: Replaced[] } {
  const at = now.toISOString();
  const out: Brief = { ...brief };
  const changed: BriefKey[] = [];
  const conflicts: BriefKey[] = [];
  const replaced: Replaced[] = [];
  for (const it of items) {
    const cur = out[it.key];
    const { next, conflict, replaced: isNew } = step(cur, it, at);
    if (isNew && !DIRECT_SOURCES.has(it.source)) replaced.push({ key: it.key, from: cur!.value });
    if (next) {
      out[it.key] = next;
      if (!changed.includes(it.key)) changed.push(it.key);
    }
    if (conflict && !conflicts.includes(it.key)) conflicts.push(it.key);
  }
  return { brief: changed.length ? out : brief, changed, conflicts: conflicts.filter((k) => out[k]?.pending_conflict), replaced };
}

/** User said "Đúng" / "Vẫn đúng": inferred or stale → confirmed. Anything else is returned unchanged. */
export function confirmCriterion(brief: Brief, key: BriefKey, now: Date): Brief {
  const c = brief[key];
  if (!c || (c.status !== 'inferred' && c.status !== 'stale')) return brief;
  const at = now.toISOString();
  return { ...brief, [key]: { ...c, status: 'confirmed', confirmed_at: at, updated_at: at } };
}

/** Answer to the conflict question: keep the old confirmed value or take the pending one. */
export function resolveConflict(brief: Brief, key: BriefKey, choice: 'old' | 'new' | 'alt', now: Date): Brief {
  const c = brief[key];
  if (!c?.pending_conflict) return brief;
  const at = now.toISOString();
  const base = withoutPending(c);
  if (choice === 'old') return { ...brief, [key]: { ...base, status: 'confirmed', confirmed_at: at, updated_at: at } };
  const next: BriefCriterion = { ...base, value: choice === 'alt' ? c.pending_conflict.alt ?? c.pending_conflict.value : c.pending_conflict.value, status: 'confirmed', confirmed_at: at, updated_at: at };
  if (c.pending_conflict.raw !== undefined) next.raw = c.pending_conflict.raw;
  else delete next.raw;
  return { ...brief, [key]: next };
}

/** Delete a criterion (Brief screen "Xoá"). Missing = absent from the map. */
export function removeCriterion(brief: Brief, key: BriefKey): Brief {
  if (!(key in brief)) return brief;
  const { [key]: _drop, ...rest } = brief;
  return rest;
}

/** confirmed → stale when `confirmed_at` is more than 14 days before `now`. Inferred criteria are never marked stale. */
export function refreshStale(brief: Brief, now: Date): Brief {
  let out: Brief | undefined;
  for (const [k, c] of Object.entries(brief) as [BriefKey, BriefCriterion][]) {
    if (c.status !== 'confirmed' || !c.confirmed_at) continue;
    if (now.getTime() - new Date(c.confirmed_at).getTime() > STALE_AFTER_MS) {
      out ??= { ...brief };
      out[k] = { ...c, status: 'stale' };
    }
  }
  return out ?? brief;
}
