/**
 * Grading for the nlu evaluation: what a sentence should be read as, and what a reading misses.
 * Expectations say what a reasonable reader would label, loosely where two labels are both fine and strictly where a
 * wrong one makes the app do the wrong thing (a booking nobody asked for, a district the user ruled out).
 */
import type { BriefKey, NluOutput } from '../../shared/src/contracts';
import { fold } from '../../shared/src/normalize/text';
import { normalizeArea } from '../../server/src/core/geo/area';

export type Want = {
  /** the intent must be one of these */
  intent?: NluOutput['intent'][];
  /** goal types that must be there / must not be there */
  goals?: string[]; noGoals?: string[];
  /** criteria the message states (in patch or vague) / criteria it does not state */
  keys?: BriefKey[]; noKeys?: BriefKey[];
  /** a place must be read whose words contain this (accents ignored); null = no place at all */
  place?: string | null;
  /** 0-based positions of the listings pointed at */
  refs?: number[];
  /** districts ruled out, by their normalized names: exactly these */
  exclude?: string[];
  /** values after code normalized the reading; [min, max] for an amount said loosely */
  values?: Partial<Record<BriefKey, number | string | string[] | [number, number]>>;
};
/** What the app knows when the sentence arrives. list: listings on screen; focus: position (from 1) of the open one; booking: a booking card is open; booked: a viewing is already confirmed; owners: who owns each listing shown, in order. */
export type Ctx = { list?: number; focus?: number; booking?: boolean; booked?: boolean; brief?: string; recent?: string[]; owners?: string[] };
/** set: "dev" sentences were seen while fixing the app, "new" ones were not; only "new" says how it does on fresh input. */
export type Case = { id: string; label: string; set: 'dev' | 'new'; text: string; ctx?: Ctx; want: Want };

const same = (got: unknown, want: unknown): boolean =>
  Array.isArray(want) && want.length === 2 && typeof want[0] === 'number' ? typeof got === 'number' && got >= want[0] && got <= (want[1] as number)
  : Array.isArray(want) ? Array.isArray(got) && [...got].sort().join('|') === [...want].sort().join('|')
  : got === want;

/** What the reading misses, in the user's language; empty when it meets every expectation. `values` only for a normalized reading. */
export function grade(want: Want, nlu: NluOutput, values?: Record<string, unknown>): string[] {
  const miss: string[] = [];
  if (want.intent && !want.intent.includes(nlu.intent)) miss.push(`nhãn ${nlu.intent}, cần ${want.intent.join('|')}`);
  const types = new Set(nlu.goals.map((g) => g.split(':')[0]));
  if (nlu.intent === 'ask_distance') types.add('distance'); // the label alone makes the app measure
  for (const g of want.goals ?? []) if (!types.has(g)) miss.push(`thiếu việc ${g}`);
  for (const g of want.noGoals ?? []) if (types.has(g)) miss.push(`thừa việc ${g}`);
  const inPatch = new Set<string>(nlu.patch.map((p) => p.key));
  const stated = new Set([...inPatch, ...nlu.vague.map((v) => v.key)]);
  for (const k of want.keys ?? []) if (!stated.has(k)) miss.push(`thiếu tiêu chí ${k}`);
  for (const k of want.noKeys ?? []) if (inPatch.has(k)) miss.push(`thừa tiêu chí ${k}`);
  const places = [...nlu.places_raw, ...nlu.patch.filter((p) => p.key === 'landmark').map((p) => p.raw)];
  if (want.place === null) for (const p of places) miss.push(`thừa địa điểm "${p}"`);
  else if (want.place !== undefined && !places.some((p) => fold(p).includes(fold(want.place!)))) miss.push(`thiếu địa điểm "${want.place}"`);
  for (const i of want.refs ?? []) if (!nlu.refs.some((r) => r.index === i)) miss.push(`thiếu căn thứ ${i + 1}`);
  if (want.exclude) {
    const got = new Set((nlu.exclude_areas ?? []).map((a) => normalizeArea(a) ?? a));
    for (const a of want.exclude) if (!got.has(a)) miss.push(`thiếu quận bị loại ${a}`);
    for (const a of got) if (!want.exclude.includes(a)) miss.push(`thừa quận bị loại ${a}`);
  }
  if (values) for (const [k, w] of Object.entries(want.values ?? {})) if (!same(values[k], w)) miss.push(`${k} = ${JSON.stringify(values[k])}, cần ${JSON.stringify(w)}`);
  return miss;
}
