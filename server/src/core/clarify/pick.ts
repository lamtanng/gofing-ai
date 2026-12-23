import type { Brief, BriefKey, QuestionOption } from '@gofind/shared/contracts';
import { formatVnd } from '@gofind/shared/normalize/money';
import { slotLabel, vnParts } from '@gofind/shared/normalize/date';
import { fold } from '@gofind/shared/normalize/text';
import { COPY, CRITERION_LABEL, fill } from '../reply/copy';
import type { Change, Suggestion } from '../search/suggest';
import { AMBIGUITY_PRIORITY, type Ambiguity } from './detect';

/** Real data the quick-reply options are built from (spec §6.2). */
export type OptionSource = {
  brief: Brief;
  /** areas that have active listings */
  areasWithListings: string[];
  /** price quantiles 25/50/75 in the relevant areas */
  priceQuantiles: [number, number, number];
  bedroomValues: number[];
  /** free viewing slots (ISO +07:00) of the listing being considered */
  slots: string[];
  /** listing ids currently shown, in order (sessions.last_results) */
  lastResults: string[];
  /** how many candidates answering `key` would remove (code-counted); higher = asked first within a kind */
  prune?: (key: string) => number;
  /** concrete candidate dates (YYYY-MM-DD) for a vague date, e.g. [date, alt_date] from resolveDateTime */
  dates?: string[];
  /** display name of a place id (landmark) */
  placeName?: (id: string) => string;
};

export type Question = { id: string; kind: string; key?: string; text: string; options: QuestionOption[] };

const RANK = new Map<string, number>(AMBIGUITY_PRIORITY.map((k, i) => [k, i]));
const MONEY_KEYS = new Set(['budget_max_vnd', 'budget_min_vnd']);

/** "T7 19/12" for a YYYY-MM-DD date. */
const dayLabel = (date: string) => slotLabel(`${date}T12:00:00+07:00`).replace(/ \d\d:\d\d$/, '');
const uniq = <T>(xs: T[]) => [...new Set(xs)];
/** User phrases are quoted in a question: cut, and never let them add a second "?". */
const quote = (raw = '') => raw.replace(/[?？]/g, '').trim().slice(0, 40);
export const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function valueText(key: string, v: unknown, data: OptionSource): string {
  if (MONEY_KEYS.has(key)) return formatVnd(Number(v));
  if (key === 'bedrooms') return fill(COPY.value_bedrooms, { n: String(v) });
  if (key === 'size_min_m2') return fill(COPY.value_size, { n: String(v) });
  if (key === 'pet') {
    const pet: Record<string, string> = { cat: COPY.pet_cat, dog: COPY.pet_dog, both: COPY.pet_both, none: COPY.pet_none };
    return pet[String(v)] ?? String(v);
  }
  if (key === 'landmark') return data.placeName?.(String(v)) ?? String(v);
  if (key === 'viewing_date' && typeof v === 'string') return dayLabel(v);
  if (key === 'viewing_time' && Array.isArray(v)) return v.join('–');
  if (Array.isArray(v)) return v.join(', ');
  return String(v);
}

function moneyOptions(data: OptionSource): QuestionOption[] {
  return uniq(data.priceQuantiles.filter((n) => Number.isFinite(n) && n > 0)).sort((a, b) => a - b)
    .map((n) => ({ label: formatVnd(n), value: String(n) }));
}

function dateOptions(dates: string[]): QuestionOption[] {
  return uniq(dates).sort().map((d) => ({ label: dayLabel(d), value: d }));
}

function conflictQuestion(key: string, data: OptionSource): Pick<Question, 'text' | 'options'> {
  const c = data.brief[key as BriefKey];
  const oldV = valueText(key, c?.value, data);
  const newV = valueText(key, c?.pending_conflict?.value, data);
  const alt = c?.pending_conflict?.alt;
  if (alt !== undefined) {
    const a = valueText(key, alt, data);
    return { text: fill(COPY.conflict_two, { old: oldV, a, b: newV }),
      options: [{ label: a, value: 'alt' }, { label: newV, value: 'new' }, { label: fill(COPY.opt_keep_value, { value: oldV }), value: 'old' }] };
  }
  const label = CRITERION_LABEL[key as BriefKey] ?? key;
  const text = key === 'budget_max_vnd'
    ? fill(COPY.conflict_budget, { old: oldV, new: newV })
    : fill(COPY.conflict_generic, { label: lowerFirst(label), old: oldV, new: newV });
  return { text, options: [{ label: oldV, value: 'old' }, { label: newV, value: 'new' }] };
}

/** Several conflicts from one message: one question, one answer for all (keep old / use new). */
function conflictsQuestion(keys: string[], data: OptionSource): Question {
  const changes = keys.map((k) => {
    const c = data.brief[k as BriefKey];
    return `${lowerFirst(CRITERION_LABEL[k as BriefKey] ?? k)} ${valueText(k, c?.value, data)} → ${valueText(k, c?.pending_conflict?.value, data)}`;
  }).join('; ').replace(/\?/g, '');
  return { id: 'conflict:*', kind: 'conflict', text: fill(COPY.conflict_many, { changes }),
    options: [{ label: COPY.opt_keep_old, value: 'old' }, { label: COPY.opt_use_new, value: 'new' }] };
}

function missingQuestion(key: string, data: OptionSource): Pick<Question, 'text' | 'options'> {
  switch (key) {
    case 'areas': return { text: COPY.missing_areas, options: uniq(data.areasWithListings).map((a) => ({ label: a, value: a })) };
    case 'budget_max_vnd': return { text: COPY.missing_budget, options: moneyOptions(data) };
    case 'bedrooms':
      return { text: COPY.missing_bedrooms,
        options: uniq(data.bedroomValues).sort((a, b) => a - b).map((n) => ({ label: fill(COPY.value_bedrooms, { n }), value: String(n) })) };
    case 'viewing_time':
      return data.slots.length
        ? { text: COPY.missing_time, options: [...data.slots].sort().map((s) => ({ label: slotLabel(s), value: s })) }
        : { text: COPY.missing_time_none, options: [] };
    case 'viewing_date': return { text: COPY.missing_date, options: dateOptions(data.slots.map((s) => s.slice(0, 10))) };
    default: return { text: fill(COPY.missing_generic, { label: CRITERION_LABEL[key as BriefKey] ?? key }), options: [] };
  }
}

function vagueValueQuestion(key: string | undefined, raw: string | undefined, data: OptionSource): Pick<Question, 'text' | 'options'> {
  if (key === 'viewing_date') {
    const given = data.dates?.length ? dateOptions(data.dates) : null;
    if (/cuoi tuan/.test(fold(raw ?? ''))) {
      return { text: COPY.vague_weekend,
        options: given ?? [{ label: COPY.opt_saturday, value: 'thứ 7' }, { label: COPY.opt_sunday, value: 'chủ nhật' }] };
    }
    return { text: COPY.vague_date, options: given ?? dateOptions(data.slots.map((s) => s.slice(0, 10))) };
  }
  if (key && MONEY_KEYS.has(key)) return { text: fill(COPY.vague_budget, { raw: quote(raw) }), options: moneyOptions(data) };
  if (key === 'viewing_time') return missingQuestion('viewing_time', data);
  const text = fill(COPY.vague_generic, { raw: quote(raw) });
  if (key === 'pet') return { text, options: [{ label: COPY.pet_cat, value: 'cat' }, { label: COPY.pet_dog, value: 'dog' }, { label: COPY.pet_none, value: 'none' }] };
  if (key === 'areas' || key === 'bedrooms') return { text, options: missingQuestion(key, data).options };
  return { text, options: [] }; // nothing to offer: pickQuestion does not ask it
}

function staleQuestion(key: string, data: OptionSource): Pick<Question, 'text' | 'options'> {
  const c = data.brief[key as BriefKey];
  const label = `${CRITERION_LABEL[key as BriefKey] ?? key}: ${valueText(key, c?.value, data)}`;
  const p = c?.confirmed_at ? vnParts(new Date(c.confirmed_at)) : null;
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = p ? `${pad(p.d)}/${pad(p.m)}/${p.y}` : '';
  return { text: fill(COPY.stale_confirm, { label, date }),
    options: [{ label: COPY.opt_still_right, value: 'confirm' }, { label: COPY.opt_remove_criterion, value: 'remove' }] };
}

/** No results: offer changes that do have results, each with its listing count. The value carries the changes. */
export function relaxQuestion(suggestions: Suggestion[], data: OptionSource): Question | null {
  if (!suggestions.length) return null;
  const say = ({ key, value }: Change) => (value === null ? fill(COPY.opt_relax_drop, { value: valueText(key, data.brief[key]?.value, data) })
    : key === 'budget_max_vnd' ? fill(COPY.opt_relax_budget, { value: valueText(key, value, data) }) : valueText(key, value, data));
  const options = suggestions.map((s) => {
    const changes = s.changes.map(say).join(', ');
    return { label: fill(COPY.opt_relax, { changes: changes.charAt(0).toUpperCase() + changes.slice(1), n: s.count }), value: `relax|${JSON.stringify(s.changes)}` };
  });
  return { id: 'relax:', kind: 'relax', text: COPY.relax_ask, options };
}

function build(a: Ambiguity, data: OptionSource): Pick<Question, 'text' | 'options'> {
  switch (a.kind) {
    case 'conflict': return conflictQuestion(a.key ?? '', data);
    case 'missing_required': return missingQuestion(a.key ?? '', data);
    case 'unclear_reference':
      return data.lastResults.length
        ? { text: fill(COPY.unclear_ref, { n: data.lastResults.length }),
          options: data.lastResults.map((id, i) => ({ label: fill(COPY.opt_listing, { i: i + 1, id }), value: id })) }
        : { text: COPY.unclear_ref_empty, options: [{ label: COPY.opt_search_now, value: 'search' }] };
    case 'vague_intent':
      return { text: COPY.vague_intent, options: [
        { label: COPY.opt_intent_search, value: 'search' }, { label: COPY.opt_intent_compare, value: 'compare' },
        { label: COPY.opt_intent_book, value: 'book' }, { label: COPY.opt_intent_message, value: 'draft_message' },
      ] };
    case 'vague_value': return vagueValueQuestion(a.key, a.raw, data);
    case 'stale_criterion': return staleQuestion(a.key ?? '', data);
  }
}

/**
 * Pick the ONE question of this turn (spec §6.2): highest-priority kind first; within that kind the key that prunes
 * most (ties keep input order). Options come from real data. Everything else is handled as stated assumptions.
 */
export function pickQuestion(as: Ambiguity[], data: OptionSource): Question | null {
  if (!as.length) return null;
  const top = Math.min(...as.map((a) => RANK.get(a.kind) ?? Infinity));
  const group = as.filter((a) => (RANK.get(a.kind) ?? Infinity) === top);
  if (top === RANK.get('conflict') && group.length > 1) return conflictsQuestion(group.map((a) => a.key ?? ''), data);
  let best = group[0];
  if (data.prune && group.length > 1) {
    let bestScore = -Infinity;
    for (const a of group) {
      const s = data.prune(a.key ?? a.raw ?? '');
      if (s > bestScore) { best = a; bestScore = s; }
    }
  }
  const q: Question = { id: `${best.kind}:${best.key ?? ''}`, kind: best.kind, ...build(best, data) };
  // "Bạn nói … cụ thể là thế nào?" with nothing to pick only stalls the chat: ask the next thing instead.
  if (best.kind === 'vague_value' && !q.options.length) return pickQuestion(as.filter((a) => a !== best), data);
  if (best.key !== undefined) q.key = best.key;
  return q;
}
