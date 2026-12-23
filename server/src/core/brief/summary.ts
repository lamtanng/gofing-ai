import { BRIEF_KEYS, type Brief, type BriefKey, type CriterionStatus } from '@gofind/shared/contracts';

const SHORT: Record<BriefKey, string> = {
  areas: 'areas', budget_max_vnd: 'budget_max', budget_min_vnd: 'budget_min', bedrooms: 'br', pet: 'pet',
  landmark: 'landmark', size_min_m2: 'size_min', viewing_date: 'date', viewing_time: 'time',
};
const MARK: Partial<Record<CriterionStatus, string>> = { confirmed: 'c', inferred: 'i', stale: 's' };

const trim = (n: number) => String(Math.round(n * 10) / 10);

/** Compact money for the model: 12_000_000 → "12tr", 8_500_000 → "8.5tr", 500_000 → "500k". Never the full number. */
function money(v: unknown): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  return n >= 1e6 ? `${trim(n / 1e6)}tr` : `${trim(n / 1e3)}k`;
}

function show(key: BriefKey, v: unknown): string {
  if (key === 'budget_max_vnd' || key === 'budget_min_vnd') return money(v);
  if (key === 'size_min_m2') return `${v}m2`;
  if (key === 'viewing_time' && Array.isArray(v)) return v.join('-');
  if (Array.isArray(v)) return v.join('|');
  return String(v);
}

/**
 * One-line brief for nlu: `key=value(status)` joined by "; ", in BRIEF_KEYS order.
 * Status marks: c=confirmed, i=inferred, s=stale. Missing criteria are omitted.
 */
export function briefSummary(brief: Brief): string {
  const parts: string[] = [];
  for (const key of BRIEF_KEYS) {
    const c = brief[key];
    const mark = c && MARK[c.status];
    if (!c || !mark || c.value === null || c.value === undefined) continue;
    parts.push(`${SHORT[key]}=${show(key, c.value)}(${mark})`);
  }
  return parts.join('; ');
}
