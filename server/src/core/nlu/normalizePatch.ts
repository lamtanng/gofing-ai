import type { BriefKey, BriefPatchItem, NluOutput, PetWish, Place } from '@gofind/shared/contracts';
import { parseMoney } from '@gofind/shared/normalize/money';
import { resolveDateTime } from '@gofind/shared/normalize/date';
import { fold } from '@gofind/shared/normalize/text';
import { normalizeArea, resolvePlace } from '../geo/area';
import { householdRooms } from './household';

export type Vague = { key: string; raw: string };
const SOURCE = 'user_message';
const NUM_WORD: Record<string, number> = { mot: 1, hai: 2, ba: 3, bon: 4, nam: 5 };

function pet(raw: string): PetWish | null {
  const f = fold(raw);
  if (/\bkhong\b/.test(f)) return 'none';
  const dog = /\b(cho|cun)\b/.test(f), cat = /\bmeo\b/.test(f);
  if (dog && cat) return 'both';
  if (dog) return 'dog';
  if (cat) return 'cat';
  return /\b(thu cung|pet)\b/.test(f) ? 'both' : null;
}

function bedrooms(raw: string): number | null {
  const f = fold(raw);
  if (/\bstudio\b/.test(f)) return 0;
  const h = householdRooms(f);
  if (h && !/phong|pn/.test(f)) return h.rooms;
  const m = /(\d{1,2})|\b(mot|hai|ba|bon|nam)\b/.exec(f);
  return m ? (m[1] ? Number(m[1]) : NUM_WORD[m[2]]) : null;
}

/**
 * The ONLY place raw spans (from the model or the rule parser) become Brief values. Anything that does not
 * normalize cleanly is reported as vague instead of guessed; unknown landmarks go to noDataPlaces.
 */
export function normalizePatch(nlu: NluOutput, now: Date, places: Place[]): { items: BriefPatchItem[]; vague: Vague[]; noDataPlaces: string[] } {
  const items: BriefPatchItem[] = [];
  const vague: Vague[] = [...nlu.vague];
  const noDataPlaces: string[] = [];
  const push = (key: BriefKey, value: unknown, mode: 'explicit' | 'inferred', raw: string) => {
    if (!items.some((i) => i.key === key)) items.push({ key, value, mode, source: SOURCE, raw });
  };

  const landmarkRaws = [...nlu.patch.filter((p) => p.key === 'landmark').map((p) => ({ raw: p.raw, mode: p.mode })),
    ...nlu.places_raw.map((raw) => ({ raw, mode: 'explicit' as const }))];

  for (const { key, raw, mode } of nlu.patch) {
    switch (key) {
      case 'areas': {
        const areas = [...new Set(raw.split(/\||,|\bhoặc\b|\bhoac\b|\bvà\b|\bva\b|\//i).map((s) => normalizeArea(s.trim())).filter((a): a is string => !!a))];
        if (areas.length) push('areas', areas, mode, raw); else vague.push({ key, raw });
        break;
      }
      case 'budget_max_vnd':
      case 'budget_min_vnd': {
        const p = parseMoney(raw);
        if (!p) { vague.push({ key, raw }); break; }
        if (key === 'budget_min_vnd' || (p.min !== undefined && p.max === undefined)) push('budget_min_vnd', p.min ?? p.max, mode, raw);
        else push('budget_max_vnd', p.max, mode, raw);
        break;
      }
      case 'bedrooms': { const n = bedrooms(raw); if (n === null) vague.push({ key, raw }); else push(key, n, mode, raw); break; }
      case 'pet': { const p = pet(raw); if (!p) vague.push({ key, raw }); else push(key, p, mode, raw); break; }
      case 'size_min_m2': {
        const m = /(\d+(?:[.,]\d+)?)/.exec(raw);
        if (m) push(key, Number(m[1].replace(',', '.')), mode, raw); else vague.push({ key, raw });
        break;
      }
      case 'viewing_date': {
        const d = resolveDateTime(raw, now);
        if (!d?.date || d.vague) { vague.push({ key, raw }); break; }
        push(key, d.date, mode, raw);
        if (nlu.patch.some((p) => p.key === 'viewing_time')) break; // the explicit time phrase wins
        if (d.time) push('viewing_time', d.time, mode, raw);
        else if (d.time_range) push('viewing_time', d.time_range, mode, raw);
        break;
      }
      case 'viewing_time': {
        const d = resolveDateTime(raw, now);
        if (d?.time) push(key, d.time, mode, raw);
        else if (d?.time_range) push(key, d.time_range, mode, raw);
        else vague.push({ key, raw });
        break;
      }
      case 'landmark': break; // handled with places_raw below
    }
  }

  for (const { raw, mode } of landmarkRaws) {
    const r = resolvePlace(raw, places);
    if ('place_id' in r) push('landmark', r.place_id, mode, raw);
    else if (!noDataPlaces.includes(raw)) noDataPlaces.push(raw);
  }
  return { items, vague, noDataPlaces };
}
