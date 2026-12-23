import type { BriefKey, BriefPatchItem, NluOutput, PetWish, Place } from '@gofind/shared/contracts';
import { parseMoney } from '@gofind/shared/normalize/money';
import { isViewingDay, resolveDateTime, type DateParse } from '@gofind/shared/normalize/date';
import { fold } from '@gofind/shared/normalize/text';
import { findAreasInText, guessAreas, normalizeArea, resolvePlace } from '../geo/area';
import { householdRooms } from './household';

export type Vague = { key: string; raw: string };
const SOURCE = 'user_message';
/** Monthly rent the app accepts from the model (VND); anything outside is a misread. */
const RENT_MIN = 500_000, RENT_MAX = 500_000_000;
const NUM_WORD: Record<string, number> = { mot: 1, hai: 2, ba: 3, bon: 4, nam: 5 };

const PETS: readonly string[] = ['cat', 'dog', 'both', 'none'] satisfies PetWish[];

function pet(raw: string): PetWish | null {
  const lower = raw.normalize('NFC').toLowerCase();
  const plain = !/[\u0300-\u036fđ]/.test(lower.normalize('NFD')); // typed without accents
  const f = fold(raw).replace(/\s*(?:duoc|dc)?\s*(?:khong|ko|k|hong|hem)\s*[?.!]*$/, ''); // "… được không?" asks, it does not refuse
  if (/\b(?:khong|ko|k|khoi)\s+(?:co\s+|can\s+)?(?:nuoi|thu cung|pet|cho|meo)\b/.test(f) || /\bno pets?\b/.test(f)) return 'none';
  // Folded "cho" is also the very common "cho" (for/allow): a dog needs its accent, or "nuoi cho" in accent-free text.
  const dog = /chó|cún/.test(lower) || /\bdogs?\b/.test(f) || (plain && /\b(?:nuoi|con|be)\s+(?:\d+\s+)?(?:con\s+)?(?:cho|cun)\b|^(?:cho|cun)$/.test(f));
  const cat = /\b(?:meo|cats?)\b/.test(f);
  if (dog && cat) return 'both';
  if (dog) return 'dog';
  if (cat) return 'cat';
  return /\b(thu cung|pets?)\b/.test(f) ? 'both' : null;
}

function bedrooms(raw: string): number | null {
  const f = fold(raw);
  if (/\bstudio\b/.test(f)) return 0;
  // "4 người…, cần căn 3 phòng ngủ": the number of rooms is what was asked for, not the head count.
  const rooms = /(\d{1,2})\s*(?:phong|pn|bedrooms?|br)\b|\b(mot|hai|ba|bon|nam)\s+(?:phong|pn)\b/.exec(f);
  if (rooms) return rooms[1] ? Number(rooms[1]) : NUM_WORD[rooms[2]];
  const h = householdRooms(f);
  if (h && !/phong|pn/.test(f)) return h.rooms;
  const m = /(\d{1,2})|\b(mot|hai|ba|bon|nam)\b/.exec(f);
  return m ? (m[1] ? Number(m[1]) : NUM_WORD[m[2]]) : null;
}

/** Every district in one span ("thủ đức bình thạnh" has no separator); else a whole-value abbreviation ("BT"). */
function areasIn(span: string): string[] {
  const found = findAreasInText(span);
  const whole = found.length ? null : normalizeArea(span.trim());
  return whole ? [whole] : found;
}

const plausibleRent = (v: unknown): v is number => typeof v === 'number' && v >= RENT_MIN && v <= RENT_MAX;

/**
 * The ONLY place raw spans (from the model or the rule parser) become Brief values. Anything that does not
 * normalize cleanly is reported as vague instead of guessed; unknown landmarks go to noDataPlaces.
 * For areas and pet the model may add its own `value`. Code checks it and uses it only for what the rules cannot read in
 * the span ("Thảo Điền"); such items become 'inferred' and their keys are listed in `guessed`.
 * For money, days and hours the model may only say the span again in digits (`plain`: "ba bữa nữa" → "3 ngày nữa"). Code reads
 * the user's words first, else computes from `plain`; such items are 'inferred' too, their keys listed in `rewritten`.
 * `places`: ids of EVERY known place named, in order; the `landmark` criterion itself holds only the first.
 * `exclude`: districts the user ruled out; they are never part of the stated areas.
 */
export function normalizePatch(nlu: NluOutput, now: Date, places: Place[]): { items: BriefPatchItem[]; vague: Vague[]; noDataPlaces: string[]; places: string[]; guessed: BriefKey[]; rewritten: BriefKey[]; exclude: string[] } {
  const exclude = [...new Set((nlu.exclude_areas ?? []).flatMap(areasIn))];
  const wanted = (areas: string[]) => areas.filter((a) => !exclude.includes(a));
  const items: BriefPatchItem[] = [];
  const vague: Vague[] = [...nlu.vague];
  const noDataPlaces: string[] = [];
  const named: string[] = [];
  const guessed: BriefKey[] = [];
  const rewritten: BriefKey[] = [];
  const pushGuess = (key: BriefKey, value: unknown, raw: string) => {
    if (items.some((i) => i.key === key)) return;
    push(key, value, 'inferred', raw);
    guessed.push(key);
  };
  const push = (key: BriefKey, value: unknown, mode: 'explicit' | 'inferred', raw: string) => {
    if (!items.some((i) => i.key === key)) items.push({ key, value, mode, source: SOURCE, raw });
  };

  /** A day or hour from the user's words, else from the model's rewording — never when the words name a calendar date that does not exist. */
  const dateFrom = (raw: string, plain: string | undefined, has: (d: DateParse) => boolean): { d: DateParse; reworded: boolean } | null => {
    const own = resolveDateTime(raw, now);
    if (own && !own.vague && has(own)) return { d: own, reworded: false };
    if (own?.vague || !plain || /\d\s*(?:[/-]|thang)\s*\d/.test(fold(raw))) return null;
    const re = resolveDateTime(plain, now);
    return re && !re.vague && has(re) ? { d: re, reworded: true } : null;
  };
  const pushRead = (key: BriefKey, value: unknown, mode: 'explicit' | 'inferred', raw: string, reworded: boolean) => {
    if (reworded && !items.some((i) => i.key === key)) rewritten.push(key);
    push(key, value, reworded ? 'inferred' : mode, raw);
  };

  const landmarkRaws = [...nlu.patch.filter((p) => p.key === 'landmark').map((p) => ({ raw: p.raw, mode: p.mode })),
    ...nlu.places_raw.map((raw) => ({ raw, mode: 'explicit' as const }))];

  for (const { key, raw, value, plain, mode } of nlu.patch) {
    switch (key) {
      case 'areas': {
        const spans = raw.split(/\||,|\bhoặc\b|\bhoac\b|\bvà\b|\bva\b|\//i);
        const named = [...new Set(spans.flatMap(areasIn))];
        const areas = wanted(named);
        // A span with no district spelled right may hold one written a letter off or squeezed together ("phú nhận",
        // "bthạnh"): the words still come first. Only then does the model's value stand in for a name the table lacks.
        const near = wanted([...new Set(spans.filter((s) => !areasIn(s).length).flatMap(guessAreas))].filter((a) => !named.includes(a)));
        const guess = near.length ? near : named.length ? [] : wanted(Array.isArray(value) ? [...new Set(value.flatMap(areasIn))] : []);
        const before = items.find((i) => i.key === 'areas'); // the model may give one entry per district
        if (before && (areas.length || guess.length)) {
          before.value = [...new Set([...(before.value as string[]), ...areas, ...guess])];
          before.raw = `${before.raw}, ${raw}`;
          if (guess.length && !guessed.includes('areas')) { before.mode = 'inferred'; guessed.push('areas'); }
        } else if (guess.length) pushGuess('areas', [...areas, ...guess], raw);
        else if (areas.length) push('areas', areas, mode, raw);
        else if (!named.length) vague.push({ key, raw });
        break;
      }
      case 'budget_max_vnd':
      case 'budget_min_vnd': {
        const own = parseMoney(raw);
        const re = own || !plain ? null : parseMoney(plain);
        const p = own ?? (re && plausibleRent(re.max ?? re.min) ? re : null);
        if (!p) { vague.push({ key, raw }); break; }
        if (key === 'budget_min_vnd' || (p.min !== undefined && p.max === undefined)) pushRead('budget_min_vnd', p.min ?? p.max, mode, raw, !own);
        else pushRead('budget_max_vnd', p.max, mode, raw, !own);
        break;
      }
      case 'bedrooms': { const n = bedrooms(raw); if (n === null) vague.push({ key, raw }); else push(key, n, mode, raw); break; }
      case 'pet': {
        const p = pet(raw);
        if (p) push(key, p, mode, raw);
        else if (typeof value === 'string' && PETS.includes(value)) pushGuess(key, value, raw);
        else vague.push({ key, raw });
        break;
      }
      case 'size_min_m2': {
        const m = /(\d+(?:[.,]\d+)?)/.exec(raw);
        if (m) push(key, Number(m[1].replace(',', '.')), mode, raw); else vague.push({ key, raw });
        break;
      }
      case 'viewing_date': {
        const r = dateFrom(raw, plain, (x) => !!x.date && isViewingDay(x.date, now));
        if (!r) { vague.push({ key, raw }); break; }
        const { d } = r;
        pushRead(key, d.date, mode, raw, r.reworded);
        if (nlu.patch.some((p) => p.key === 'viewing_time')) break; // the explicit time phrase wins
        if (d.time || d.time_range) pushRead('viewing_time', d.time ?? d.time_range, mode, raw, r.reworded);
        break;
      }
      case 'viewing_time': {
        // An exact hour first, from the words or their rewording ("chín giờ sáng"); a part of the day only when no hour is said.
        const r = dateFrom(raw, plain, (x) => !!x.time) ?? dateFrom(raw, plain, (x) => !!x.time_range);
        if (r) pushRead(key, r.d.time ?? r.d.time_range, mode, raw, r.reworded); else vague.push({ key, raw });
        break;
      }
      case 'landmark': break; // handled with places_raw below
    }
  }

  for (const { raw, mode } of landmarkRaws) {
    const r = resolvePlace(raw, places);
    if ('place_id' in r) { push('landmark', r.place_id, mode, raw); if (!named.includes(r.place_id)) named.push(r.place_id); }
    else if (!noDataPlaces.includes(raw)) noDataPlaces.push(raw);
  }
  // A value read cleanly is not also asked about ("thứ 7" in both patch and vague).
  return { items, vague: vague.filter((v) => !items.some((i) => i.key === v.key)), noDataPlaces, places: named, guessed, rewritten, exclude };
}
