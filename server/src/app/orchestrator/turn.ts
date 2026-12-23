import { performance } from 'node:perf_hooks';
import type {
  AssistantBlock, Brief, BriefKey, BriefPatchItem, ChatRequest, ChatResponse, ConfirmationCard, InfoTopic, Listing, ListingView, NluOutput, Place, Plan, Subtask, Viewer,
} from '@gofind/shared/contracts';
import { BRIEF_KEYS, INFO_TOPICS } from '@gofind/shared/contracts';
import { formatVnd, parseMoney } from '@gofind/shared/normalize/money';
import { isViewingDay, resolveDateTime, slotLabel } from '@gofind/shared/normalize/date';
import { fold } from '@gofind/shared/normalize/text';
import { applyPatch, confirmCriterion, refreshStale, removeCriterion, resolveConflict, sameValue, type Replaced } from '../../core/brief/stateMachine';
import { briefSummary } from '../../core/brief/summary';
import { detectAmbiguities, REQUIRED_FOR_SEARCH } from '../../core/clarify/detect';
import { lowerFirst, pickQuestion, relaxQuestion, type OptionSource, type Question } from '../../core/clarify/pick';
import { firstUnmet, type Action } from '../../core/flow/preconditions';
import { normalizeArea } from '../../core/geo/area';
import { estimateRoute } from '../../core/geo/distance';
import { detectFinancial, fastPath } from '../../core/nlu/fastpath';
import { reconcile } from '../../core/nlu/reconcile';
import { normalizePatch, type Vague } from '../../core/nlu/normalizePatch';
import { undecidedAmounts } from '../../core/nlu/undecided';
import { buildPlan } from '../../core/planner/build';
import { validatePlan } from '../../core/planner/validate';
import { scrubPii } from '../../core/privacy/pii';
import { COPY, CRITERION_LABEL, fill } from '../../core/reply/copy';
import { hasTopic, listAnswer, listingAnswer, partOfAmenity } from '../../core/reply/listingInfo';
import { renderBlocks, type TurnOutcome } from '../../core/reply/render';
import { dedupeListings, type DedupeGroup } from '../../core/search/dedupe';
import { filterListings, isStalePrice, type Candidate, type Relaxation } from '../../core/search/filter';
import { rankCandidates, type Ranked } from '../../core/search/rank';
import { availableSlots, isForRent } from '../../core/search/slots';
import { applyChanges, suggestChanges, type Change } from '../../core/search/suggest';
import { createCachedLlm } from '../agents/cachedLlm';
import { runComposer, templateComposer, composerFacts, toComposerCard } from '../agents/composer';
import { runNlu, type ScreenState } from '../agents/nlu';
import type { LlmLike } from '../agents/types';
import { createBudget, type Pressure } from '../executor/budget';
import { runPlan, type StepCtx, type StepResult } from '../executor/run';
import type { Step } from './steps';
import type { Tools } from '../tools/registry';
import type { Db } from '../../infra/db/db';
import type { ActionGate } from '../../infra/gate/actionGate';
import type { ListingService } from '../../infra/listings/listingService';
import { createBriefRepo } from '../../infra/repos/brief';
import { createCommitLogRepo } from '../../infra/repos/commitLog';
import { createPlansRepo } from '../../infra/repos/plans';
import { createReadingsRepo } from '../../infra/repos/readings';
import { createSessionsRepo } from '../../infra/repos/sessions';
import type { Telemetry } from '../../infra/repos/telemetry';

export type OrchestratorDeps = {
  db: Db; svc: ListingService; gate: ActionGate; llm: LlmLike; tools: Tools; telemetry: Telemetry;
  clock: () => Date; viewer: () => Viewer; secret: string;
  /** test switch (DISABLED_STEPS): code steps to skip */
  disabledSteps?: ReadonlySet<Step>;
};

/** listings shown after a search when the user names no number; the model is given as many owner names */
const SEARCH_SHOW = 10;
/** a comparison of "everything on screen" covers this many, the best ranked: each listing is paid for in the composer call */
const COMPARE_MAX = 5;
/** free viewing slots offered as buttons in one question */
const SLOT_BUTTONS = 6;
const DEFAULT_N = 3;
/** The label stands in for goals when the model leaves them empty. */
const GOAL_OF: Partial<Record<NluOutput['intent'], string>> = { compare: 'compare', draft_message: 'draft_message:best', book: 'book:best' };
/** pending_question.resume_goals entry: the listing question to answer once the user picks a listing. */
const INFO_GOAL = 'info:';
/** … with the topic the model read for that question, so the answer after "which listing?" is the one first asked for. */
const TOPIC_GOAL = 'info_topic:';
const topicOf = (held: string[] | undefined) => INFO_TOPICS.find((x) => held?.includes(TOPIC_GOAL + x));
/** … or: draft a message to its owner instead of booking it. */
const DRAFT_GOAL = 'draft';
const isUnread = (date: string | null | undefined, now: Date) => !date || !isViewingDay(date, now);
/** Two viewings closer than this cannot both be made. */
const CLASH_MS = 60 * 60e3;
/** Intents that never answer the pending question, whatever number the model attached. */
const NOT_AN_ANSWER = new Set<NluOutput['intent']>(['smalltalk', 'ask_listing_info', 'ask_status', 'ask_distance', 'cancel']);
/** The question as stored with the session: goals on hold resume once it is answered. */
type Pending = Question & { resume_goals?: string[] };
const relaxChanges = (value: string): Change[] => JSON.parse(value.slice(value.indexOf('|') + 1)) as Change[];
/** Criteria that say something about the home itself, so a provisional list means something. */
const HOME_KEYS = BRIEF_KEYS.filter((k) => !k.startsWith('viewing_'));
type SearchResult = { ranked: Ranked[]; relaxed: Relaxation[]; groups: Map<string, DedupeGroup>; maybe: Map<string, string[]> };
type Turn = {
  /** the user's message, PII-scrubbed */
  text: string;
  viewer: Viewer; now: Date; brief: Brief; session: ReturnType<ReturnType<typeof createSessionsRepo>['current']>;
  out: TurnOutcome; vague: Vague[]; unresolvedRefs: string[]; intentUnknown: boolean; shown?: string[];
  focus?: string | null; question?: Question | null; /** places the user named that have no data */ noPlace: string[]; /** ids of the known places this message names, in order */ places: string[]; cardCreated: boolean; searched: boolean;
  /** Goals put on hold while the user resolves a conflict; stored with the pending question. */
  resume?: string[];
  /** what this message says about the viewing: nothing, a day, or an hour (with or without a day) */
  when?: 'day' | 'hour';
  /** a viewing day was said that cannot be used (passed, does not exist, not readable): the saved one is not what is meant */
  badDay?: boolean;
  /** a number was said that is not on the list ("căn thứ 9") */
  offList?: boolean;
  /** the listings a reference could mean (two of one owner): the only ones offered when the app asks which */
  among?: string[];
  /** the listing the message names by its id */
  named?: string;
  /** saved values this message replaced: named in the reply and offered back */
  replaced: Replaced[];
  /** a list was on screen and only the place changed: the reply states the distances */
  sayDistance?: boolean;
  /** the day a question about free viewing slots asks about; never saved as the day wanted */
  askedDay?: string;
};

/**
 * One chat turn (spec §3): scrub → fast path | nlu → normalize → brief → plan/flow → ≤1 question → render.
 * Routine replies are code templates; the model is used only for nlu (free text) and composer (compare + message).
 */
export function createOrchestrator(d: OrchestratorDeps) {
  const briefs = createBriefRepo(d.db);
  const sessions = createSessionsRepo(d.db);
  const plans = createPlansRepo(d.db);
  const readings = createReadingsRepo(d.db);
  const commits = createCommitLogRepo(d.db);
  const llm = createCachedLlm(d.llm, (agent) => d.telemetry.cacheHit(agent));

  // ---------- helpers ----------
  const placeOf = (brief: Brief): Place | undefined => {
    const id = brief.landmark?.status !== 'missing' ? brief.landmark?.value : undefined;
    return typeof id === 'string' ? d.svc.places().find((p) => p.id === id) : undefined;
  };
  const placeName = (id: string) => d.svc.places().find((p) => p.id === id)?.name ?? id;
  const valueOf = (brief: Brief, key: BriefKey) => (brief[key] && brief[key]!.status !== 'missing' ? brief[key]!.value : undefined);
  /** The wanted viewing day, while it is still ahead. */
  const viewingDate = (t: Turn) => { const v = valueOf(t.brief, 'viewing_date'); return !t.badDay && typeof v === 'string' && isViewingDay(v, t.now) ? v : null; };
  const dayLabel = (date: string) => slotLabel(`${date}T12:00:00+07:00`).replace(/ \d\d:\d\d$/, '');

  function displayValue(key: BriefKey, v: unknown, raw: string | undefined, now: Date): string {
    switch (key) {
      case 'areas': return Array.isArray(v) ? v.join(', ') : String(v);
      case 'budget_max_vnd': case 'budget_min_vnd': {
        if (typeof v !== 'number') return String(v);
        const p = raw ? parseMoney(raw) : null; // "khoảng 15 triệu" is searched as ±10%: say so, or 16,5 looks like a misread
        return p?.approx && p.min !== undefined && p.max !== undefined
          ? fill(COPY.value_budget_approx, { value: formatVnd(v), said: formatVnd(Math.round((p.min + p.max) / 2)) }) : formatVnd(v);
      }
      case 'bedrooms': return raw && /người lớn|vợ chồng/i.test(raw)
        ? fill(COPY.value_bedrooms_household, { n: Number(v), raw }) : fill(COPY.value_bedrooms, { n: Number(v) });
      case 'size_min_m2': return fill(COPY.value_size, { n: Number(v) });
      case 'pet': return (COPY as Record<string, string>)[`pet_${v}`] ?? String(v);
      case 'landmark': return placeName(String(v));
      case 'viewing_date': return (raw && resolveDateTime(raw, now)?.explain?.replace(/ lúc \d\d:\d\d$/, '')) || dayLabel(String(v));
      case 'viewing_time': return Array.isArray(v) ? v.join('–') : String(v);
    }
  }
  const assume = (t: Turn, key: BriefKey, text: string) => {
    t.out.assumptions = t.out.assumptions.filter((a) => a.key !== key);
    t.out.assumptions.push({ key, text });
  };

  function search(t: Turn): SearchResult {
    const { candidates, relaxed } = d.tools['listings.query'].run({ brief: t.brief }) as { candidates: Candidate[]; relaxed: Relaxation[] };
    const dd = dedupeListings(candidates.map((c) => c.listing), d.svc.hashesOf);
    const hidden = new Set(dd.groups.flatMap((g) => g.merged_ids.filter((id) => id !== g.representative_id)));
    const maybe = new Map<string, string[]>();
    for (const [a, b] of dd.maybe_dups) { maybe.set(a, [...(maybe.get(a) ?? []), b]); maybe.set(b, [...(maybe.get(b) ?? []), a]); }
    const ranked = rankCandidates(candidates.filter((c) => !hidden.has(c.listing.id)), placeOf(t.brief));
    return { ranked, relaxed, groups: new Map(dd.groups.map((g) => [g.representative_id, g])), maybe };
  }

  /** One listing outside a search result, with the same price, budget and pet labels a search would give it. */
  function viewOf(t: Turn, l: Listing, extra: Parameters<ListingService['toView']>[2] = {}): ListingView {
    const v = d.svc.toView(l, t.viewer, extra);
    const max = valueOf(t.brief, 'budget_max_vnd'); const pet = valueOf(t.brief, 'pet');
    const stale_price = isStalePrice(l.price_updated_at, t.now);
    return { ...v, labels: {
      ...v.labels, stale_price, pet_unknown: l.pet_policy === 'unknown' && !!pet && pet !== 'none',
      budget_status: stale_price || typeof max !== 'number' ? 'unconfirmed' : l.price_vnd <= max ? 'within' : 'over',
    } };
  }

  function views(t: Turn, s: SearchResult, rs: Ranked[]): ListingView[] {
    return rs.map((r) => {
      const g = s.groups.get(r.listing.id);
      return d.svc.toView(r.listing, t.viewer, {
        labels: {
          stale_price: r.stale_price, budget_status: r.budget_status, pet_unknown: r.pet_unknown,
          merged: g ? { count: g.merged_ids.length, merged_ids: g.merged_ids, ...(g.price_range && { price_range: g.price_range }) } : null,
          maybe_dup_of: s.maybe.get(r.listing.id) ?? [],
        },
        ...(r.distance && { distance: r.distance }),
        score: r.score,
      });
    });
  }

  /** Results over budget are never called matching. `shown`: how many cards follow; said when it is fewer than the count. */
  const foundText = (s: SearchResult, partial = false, shown = s.ranked.length) =>
    [fill(s.relaxed.includes('budget_tolerance') ? COPY.result_over : partial ? COPY.result_partial : COPY.result_found, { n: s.ranked.length }),
      ...(shown > 0 && shown < s.ranked.length ? [fill(COPY.result_top, { k: shown })] : [])].join(' ');

  /** Name each replaced value next to the new one, and attach a button that brings the old one back. */
  function tellReplaced(t: Turn) {
    const rows = t.replaced.filter((r) => t.brief[r.key] && !sameValue(t.brief[r.key]!.value, r.from));
    if (!rows.length) return;
    const show = (key: BriefKey, v: unknown) => displayValue(key, v, undefined, t.now);
    const changes = rows.map((r) => `${lowerFirst(CRITERION_LABEL[r.key])} ${show(r.key, r.from)} → ${show(r.key, t.brief[r.key]!.value)}`).join('; ');
    t.out.text = [fill(COPY.brief_changed, { changes }), t.out.text].filter(Boolean).join(' ');
    for (const r of rows) {
      if (!t.out.assumptions.some((a) => a.key === r.key)) assume(t, r.key, `${CRITERION_LABEL[r.key]}: ${show(r.key, t.brief[r.key]!.value)}`);
      t.out.assumptions = t.out.assumptions.map((a) => (a.key === r.key
        ? { ...a, undo: { label: fill(COPY.opt_undo, { value: show(r.key, r.from) }), value: JSON.stringify(r.from) } } : a));
    }
  }

  function showResults(t: Turn, s: SearchResult, n: number): ListingView[] {
    const vs = views(t, s, s.ranked.slice(0, n));
    t.out.listings = vs;
    t.shown = vs.map((v) => v.id);
    t.searched = true;
    if (s.relaxed.includes('pet_unknown')) t.out.notices.push({ level: 'info', text: COPY.result_relaxed_pet });
    if (s.relaxed.includes('budget_tolerance')) t.out.notices.push({ level: 'warn', text: COPY.result_relaxed_budget });
    return vs;
  }

  const slotsOf = (id: string, date: string | null): string[] =>
    ((d.tools['slots.available'].run({ ids: [id], date }) as Record<string, string[]>)[id]) ?? [];

  /** The user's coming viewing that the given slot collides with (another listing, less than an hour apart). */
  const clashOf = (t: Turn, slot: string, id?: string) => upcoming(t).find((b) => b.listing_id !== id && Math.abs(Date.parse(b.slot) - Date.parse(slot)) < CLASH_MS);
  /** The coming viewing of this listing that the message does not ask to move: no other day or hour is said. */
  function keptViewing(t: Turn, id: string) {
    const mine = upcoming(t).filter((b) => b.listing_id === id);
    if (!t.when) return mine[0];
    const day = viewingDate(t); const hour = valueOf(t.brief, 'viewing_time');
    return mine.find((b) => b.slot.startsWith(day ?? '') && (t.when === 'day' || b.slot.slice(11, 16) === hour));
  }
  /** Conditions on the listing itself, checked by every path that books or writes. Says what is missing; true = stop here. */
  function stopped(t: Turn, action: Action, id: string, slot?: string | null): boolean {
    const l = d.svc.byId(id); const kept = action === 'book' && !slot ? keptViewing(t, id) : undefined; // an hour picked is a new wish
    const need = firstUnmet(action, { list: t.session.last_results.length, listing: true, available: !!l && isForRent(l), booked: !!kept });
    if (need === 'available') t.out.text = fill(COPY.listing_gone, { id });
    else if (need === 'not_booked') { t.out.text = fill(COPY.already_booked, { id, slot: slotLabel(kept!.slot) }); t.focus = id; }
    return need !== null;
  }

  /** The viewing of this listing is over and no other one is asked for: say so and offer its free hours. True = answered. */
  function viewingOver(t: Turn, id: string): boolean {
    if (t.when || d.gate.listPending().some((c) => c.action === 'book_viewing' && c.params.listing_id === id)) return false;
    const over = past(t).filter((b) => b.listing_id === id).at(-1);
    if (!over) return false;
    t.focus = id;
    t.out.text = fill(COPY.viewing_over, { id, slot: slotLabel(over.slot) });
    const free = slotsOf(id, null);
    if (free.length) t.question = slotQuestion(fill(COPY.view_again, { id }), free);
    return true;
  }
  /** The listings of a question that are still for rent; the others are named once. */
  function stillForRent(t: Turn, ids: string[]): string[] {
    const gone = ids.filter((id) => { const l = d.svc.byId(id); return !l || !isForRent(l); });
    for (const id of gone) { const text = fill(COPY.listing_gone, { id }); if (!t.out.notices.some((n) => n.text === text)) t.out.notices.push({ level: 'warn', text }); }
    return ids.filter((id) => !gone.includes(id));
  }

  /** Slot matching the wanted time: exact HH:mm, inside a range, or the earliest free one. null = wanted time not free. */
  function chooseSlot(t: Turn, all: string[]): string | null {
    if (!all.length) return null;
    const { brief } = t;
    const slots = [...all.filter((s) => !clashOf(t, s)), ...all.filter((s) => clashOf(t, s))]; // another viewing at that hour: last choice
    const want = valueOf(brief, 'viewing_time');
    const hhmm = (s: string) => s.slice(11, 16);
    // The hour of an earlier day is a preference on a new day, not a condition.
    if (typeof want === 'string') return slots.find((s) => hhmm(s) === want) ?? (t.when === 'day' ? slots[0] : null);
    if (Array.isArray(want) && want.length === 2) return slots.find((s) => hhmm(s) >= want[0] && hhmm(s) <= want[1]) ?? null;
    return slots[0];
  }

  /** §17.5: the chosen listing has no slot on the date → one question: it on its nearest other date, or the next listing with a slot that day. */
  function noSlotQuestion(t: Turn, id: string, date: string, others: string[]): Question | null {
    const options: { label: string; value: string }[] = [];
    const nearest = availableSlots(d.svc.byId(id)!, null, t.now, commits.bookedKeys())[0];
    if (nearest) options.push({ label: fill(COPY.opt_book_at, { id, slot: slotLabel(nearest) }), value: `book|${id}|${nearest}` });
    for (const o of others) {
      if (o === id) continue;
      const s = slotsOf(o, date)[0];
      if (s) { options.push({ label: fill(COPY.opt_book_at, { id: o, slot: slotLabel(s) }), value: `book|${o}|${s}` }); break; }
    }
    if (!options.length) return null;
    return { id: `best_no_slot:${id}`, kind: 'best_no_slot', text: fill(COPY.best_no_slot, { id, date: dayLabel(date) }), options };
  }

  function askItems(t: Turn, v: ListingView): string[] {
    if (v.labels.stale_price) return [COPY.ask_current_price, COPY.ask_availability, COPY.ask_fees];
    const pet = valueOf(t.brief, 'pet');
    return v.labels.pet_unknown && pet && pet !== 'none' ? [COPY.ask_availability, COPY.ask_pet] : [COPY.ask_availability];
  }

  async function compose(t: Turn, top: ListingView[], best: ListingView, pressure: Pressure, subtask_id: string | undefined, slot: boolean) {
    const facts = composerFacts(top);
    const input = { top: top.map(toComposerCard), best: best.id, owner_name: best.contact.name, ask: askItems(t, best), ...(!slot && { slot: false }),
      ...(facts && Object.keys(facts).length > 0 && { facts }) };
    if (pressure === 'exhausted') return { output: templateComposer(input), source: 'template' as const, call_ids: [] as string[], degraded: true };
    const r = await runComposer(llm, input, { compact: pressure === 'compact', subtask_id });
    const failed = d.telemetry.calls().some((c) => r.call_ids.includes(c.call_id) && c.status === 'error');
    if (failed && !t.out.notices.some((x) => x.text === COPY.llm_degraded)) t.out.notices.push({ level: 'warn', text: COPY.llm_degraded });
    return { ...r, degraded: false };
  }

  /** Create the booking card and (optionally) the linked message card. Older pending cards are cancelled. */
  function createCards(t: Turn, listingId: string, slot: string, messageTemplate: string | null): ConfirmationCard[] {
    // One viewing waits at a time (its message goes with it). A message to another owner does not depend on this one: it stays.
    for (const c of d.gate.listPending()) if (c.action === 'book_viewing' || c.params.listing_id === listingId) d.gate.cancel(c.id);
    const slots = slotsOf(listingId, slot.slice(0, 10));
    const book = d.tools['gate.createConfirmation'].run({ action: 'book_viewing', params: { listing_id: listingId, slot }, options: { slots } }) as ConfirmationCard;
    const cards = [book];
    if (messageTemplate) {
      const text_template = scrubPii(messageTemplate).text.slice(0, 1000);
      cards.push(d.tools['gate.createConfirmation'].run({ action: 'send_message', params: { listing_id: listingId, text_template, text: '' }, linked_to: book.id }) as ConfirmationCard);
    }
    t.out.cards.push(...cards);
    t.cardCreated = true;
    t.focus = listingId;
    const other = commits.bookings(t.viewer.user_id).find((b) => b.listing_id === listingId && b.slot !== slot && new Date(b.slot) > t.now);
    if (other) t.out.notices.push({ level: 'warn', text: fill(COPY.booking_remains, { id: listingId, slot: slotLabel(other.slot) }) });
    const clash = clashOf(t, slot, listingId);
    if (clash) t.out.notices.push({ level: 'warn', text: fill(COPY.time_clash, { id: clash.listing_id, slot: slotLabel(clash.slot) }) });
    t.out.text = fill(messageTemplate ? COPY.booking_ready : COPY.booking_ready_only, { id: listingId, slot: slotLabel(slot) });
    if (valueOf(t.brief, 'viewing_time') !== slot.slice(11, 16)) assume(t, 'viewing_time', fill(COPY.slot_assumption, { slot: slotLabel(slot) }));
    return cards;
  }

  /** One question for day and hour together: each button is a real free slot, so one tap is enough to prepare the booking. */
  const slotQuestion = (text: string, slots: string[]): Question => ({ id: 'missing_required:viewing_time', kind: 'missing_required', key: 'viewing_time', text,
    options: [...slots].sort().slice(0, SLOT_BUTTONS).map((s) => ({ label: slotLabel(s), value: s })) });

  /** The listing is known but the day or time is not: ask for it, offering its real free slots. */
  function askViewing(t: Turn, id: string, key: 'viewing_date' | 'viewing_time') {
    t.focus = id;
    const data = optionSource(t);
    if (!data.slots.length) { t.out.text = fill(COPY.booking_no_slots, { id }); return; }
    const want = valueOf(t.brief, 'viewing_time'); const date = viewingDate(t);
    if (key === 'viewing_time' && want !== undefined && date) {
      // The hour was given and is not free: say that, and offer what is — asking "what time?" again would ignore the user.
      const later = availableSlots(d.svc.byId(id)!, null, t.now, commits.bookedKeys()).find((s) => !s.startsWith(date));
      t.out.text = fill(COPY.time_taken, { id, time: Array.isArray(want) ? want.join('–') : String(want), date: dayLabel(date) });
      t.question = slotQuestion(COPY.pick_free_slot, [...data.slots, ...(later ? [later] : [])]);
      return;
    }
    if (key === 'viewing_date' && data.dates) {
      // "cuối tuần": only its days that are really free; when there is none, say so before offering the others.
      const free = data.slots.filter((s) => data.dates!.includes(s.slice(0, 10)));
      const open = [...new Set(free.map((s) => s.slice(0, 10)))];
      t.out.text = open.length === 1 ? fill(COPY.weekend_one, { id, day: dayLabel(open[0]) }) : open.length ? fill(COPY.select_done, { id }) : fill(COPY.weekend_none, { id });
      t.question = slotQuestion(COPY.missing_slot, free.length ? free : data.slots);
      return;
    }
    t.out.text ??= fill(COPY.select_done, { id });
    // An hour said without a day keeps only the slots at that hour, when there are any. The hour of an earlier day does not.
    const at = t.when === 'day' ? [] : data.slots.filter((s) => (Array.isArray(want) ? s.slice(11, 16) >= want[0] && s.slice(11, 16) <= want[1] : s.slice(11, 16) === want));
    t.question = slotQuestion(COPY.missing_slot, at.length ? at : data.slots);
  }

  /** Book a specific listing (select / ref / quick reply), drafting the message with the template (0 tokens) unless one is given (null = none). */
  function bookListing(t: Turn, id: string, slot: string | null, others: string[], message?: string | null) {
    const date = slot ? slot.slice(0, 10) : viewingDate(t);
    const l = d.svc.byId(id);
    if (!l || stopped(t, 'book', id, slot)) return;
    // The user moved on to this listing: a card for another one must not stay confirmable, whether or not this one can be booked.
    const old = d.gate.listPending().find((c) => c.action === 'book_viewing' && c.params.listing_id !== id);
    if (old) {
      d.gate.cancel(old.id);
      t.out.notices.push({ level: 'info', text: fill(COPY.booking_dropped, { old: String(old.params.listing_id), id }) });
    }
    if (!slot && viewingOver(t, id)) return;
    if (!date) { askViewing(t, id, 'viewing_date'); return; }
    const free = slotsOf(id, date);
    const chosen = slot && free.includes(slot) ? slot : slot ? null : chooseSlot(t, free);
    if (!chosen) {
      if (free.length) { askViewing(t, id, 'viewing_time'); return; }
      t.question = noSlotQuestion(t, id, date, others);
      if (!t.question) t.out.text = fill(COPY.booking_no_slots, { id });
      const kept = upcoming(t).find((b) => b.listing_id === id);
      if (kept) t.out.notices.push({ level: 'warn', text: fill(COPY.booking_remains, { id, slot: slotLabel(kept.slot) }) });
      t.focus = id;
      return;
    }
    const v = viewOf(t, l);
    const msg = message !== undefined ? message : templateComposer({ top: [toComposerCard(v)], best: id, owner_name: v.contact.name, ask: askItems(t, v) }).message;
    createCards(t, id, chosen, msg);
  }

  /**
   * The viewing day or time changed while a booking card was pending: that card must not stay confirmable. Cancels it
   * (and its message) and returns what it was for, so the same listing can be offered at the new time.
   */
  function dropOutdatedBooking(t: Turn, before: Brief): { id: string; message: string | null } | null {
    if ((['viewing_date', 'viewing_time'] as const).every((k) => sameValue(valueOf(before, k), valueOf(t.brief, k)))) return null;
    const pending = d.gate.listPending();
    const card = pending.find((c) => c.action === 'book_viewing');
    if (!card) return null;
    const slot = String(card.params.slot);
    if (slot.startsWith(viewingDate(t) ?? '-') && chooseSlot(t, [slot])) return null; // what is said now is what the card already has
    const message = pending.find((c) => c.action === 'send_message' && c.linked_to === card.id)?.params.text_template;
    d.gate.cancel(card.id);
    return { id: String(card.params.listing_id), message: typeof message === 'string' ? message : null };
  }

  /** Run a turn's goals; when only the viewing time of a pending booking changed, re-book that listing instead. */
  async function runOrRebook(t: Turn, before: Brief, goals: string[], run: () => Promise<void> | void) {
    const old = dropOutdatedBooking(t, before);
    const homeChanged = HOME_KEYS.some((k) => !sameValue(valueOf(before, k), valueOf(t.brief, k)));
    if (!old || homeChanged || goals.some((g) => g.startsWith('book'))) await run();
    else bookListing(t, old.id, null, t.session.last_results, old.message);
    if (old) t.out.text = [COPY.booking_replaced, t.out.text].filter(Boolean).join(' ');
  }

  // ---------- flows ----------
  /** Nothing matches: say why, and offer the changes that do have results. */
  function noResults(t: Turn) {
    const count = (brief: Brief) => search({ ...t, brief }).ranked.length;
    const areas = valueOf(t.brief, 'areas');
    const emptyArea = Array.isArray(areas) && areas.length > 0 && count({ areas: t.brief.areas }) === 0;
    t.out.text = emptyArea ? fill(COPY.result_none_area, { areas: areas.join(', ') }) : COPY.result_none;
    t.question = relaxQuestion(suggestChanges(d.svc.all(), t.brief, t.now, count), optionSource(t));
  }

  function searchFlow(t: Turn, n = SEARCH_SHOW, partial = false) {
    const s = search(t);
    // Nothing known yet: any list would be arbitrary, so only state the stock; the clarify module asks for the area.
    if (s.ranked.length && !HOME_KEYS.some((k) => valueOf(t.brief, k) != null)) { t.out.text = fill(COPY.stock_only, { n: s.ranked.length }); return; }
    const vs = showResults(t, s, n);
    if (!vs.length) { noResults(t); return; }
    t.out.text = [foundText(s, partial, vs.length), t.sayDistance ? distanceText(t, vs) : ''].filter(Boolean).join(' ');
    t.out.notices = t.out.notices.filter((x) => x.text !== COPY.result_relaxed_budget); // the reply itself says it
  }

  const nearestFirst = (vs: ListingView[]) => [...vs].sort((a, b) => (a.distance?.km ?? Infinity) - (b.distance?.km ?? Infinity));

  /** The places distances are measured to: those this message names, else the one in the brief. */
  const placesOf = (t: Turn): Place[] => {
    const named = t.places.map((id) => d.svc.places().find((p) => p.id === id)).filter((p): p is Place => !!p);
    const saved = placeOf(t.brief);
    return named.length ? named : saved ? [saved] : [];
  };

  /** Listings already on screen as views, each with its distance to the (first) place asked about when there is one. */
  function screenViews(t: Turn, ids: string[]): ListingView[] {
    const s = search(t);
    const byId = new Map(views(t, s, s.ranked.filter((r) => ids.includes(r.listing.id))).map((v) => [v.id, v]));
    const [place] = placesOf(t);
    return ids.map((id) => {
      const l = d.svc.byId(id);
      const v = byId.get(id) ?? (l && viewOf(t, l));
      return v && l && place ? { ...v, distance: { ...estimateRoute(l, place), place_id: place.id } } : v;
    }).filter((v): v is ListingView => !!v);
  }

  /** The distances in words, one sentence per place, nearest first. Computed from coordinates: the model never writes these numbers. */
  function distanceText(t: Turn, vs: ListingView[]): string {
    if (!vs.length) return '';
    return placesOf(t).map((place) => {
      const near = vs.map((v) => ({ id: v.id, km: estimateRoute(v, place).km })).sort((a, b) => a.km - b.km);
      const list = near.map((x) => fill(COPY.distance_item, { id: x.id, km: String(x.km).replace('.', ',') })).join(', ');
      return fill(near.length > 1 ? COPY.distance_order : COPY.distance_one, { place: place.name, list });
    }).join(' ');
  }

  /** "Căn nào gần X hơn?" about the list on screen: the same listings, nearest first, with the distances stated. */
  function distanceFlow(t: Turn, ids: string[]): boolean {
    if (!placesOf(t).length) return false;
    const left = stillForRent(t, ids);
    if (!left.length) return ids.length > 0;
    const vs = nearestFirst(screenViews(t, left));
    const text = distanceText(t, vs);
    if (!text) return false;
    t.out.listings = vs;
    if (vs.length > 1) t.shown = vs.map((v) => v.id); else t.focus = vs[0].id; // about one listing: the list on screen stays
    t.out.text = text;
    return true;
  }

  /** A message card alone (no booking): template text without a time, 0 tokens. */
  function draftFlow(t: Turn, id: string | undefined, written?: string) {
    const l = id ? d.svc.byId(id) : undefined;
    if (!l) { t.out.text = COPY.select_missing; return; }
    if (stopped(t, 'draft_message', l.id)) return;
    t.focus = l.id; t.cardCreated = true;
    // A message already waits with the booking of this listing: show it again, a second one would be sent twice.
    const pending = d.gate.listPending();
    const waiting = pending.find((c) => c.action === 'send_message' && c.linked_to && c.params.listing_id === l.id);
    if (waiting) {
      const booking = pending.find((c) => c.id === waiting.linked_to);
      const hour = String((booking ?? waiting).params.slot);
      if (booking ? slotsOf(l.id, null).includes(hour) : new Date(hour) > t.now) {
        t.out.cards.push(...[...(booking ? [booking] : []), waiting].map((c) => d.gate.renew(c))); // shown again = can be confirmed
        t.out.text = fill(booking ? COPY.draft_with_booking : COPY.draft_ready, { id: l.id });
        return;
      }
      d.gate.cancel((booking ?? waiting).id); // its hour is gone: a message without it
    }
    for (const c of pending) if (c.action === 'send_message' && !c.linked_to) d.gate.cancel(c.id); // an older draft on its own; bookings stay
    const slot = upcoming(t).find((b) => b.listing_id === l.id)?.slot;
    const v = viewOf(t, l);
    const msg = !slot && written ? written : templateComposer({ top: [toComposerCard(v)], best: l.id, owner_name: v.contact.name, ask: askItems(t, v), ...(!slot && { slot: false }) }).message;
    const card = d.tools['gate.createConfirmation'].run({ action: 'send_message', params: { listing_id: l.id, text_template: scrubPii(msg).text.slice(0, 1000), text: '', ...(slot && { slot }) } }) as ConfirmationCard;
    t.out.cards.push(card);
    const again = commits.messages(t.viewer.user_id).some((m) => m.listing_id === l.id);
    t.out.text = [again ? fill(COPY.draft_again, { id: l.id }) : '', fill(COPY.draft_ready, { id: l.id })].filter(Boolean).join(' ');
  }

  /** Compare listings already shown (the referenced ones, or all last results) with the composer. */
  /** The listings a comparison is about: the ones pointed at (two or more), else everything on screen. */
  const pointedAt = (t: Turn, indexes: number[]) =>
    (indexes.length >= 2 ? indexes.map((i) => t.session.last_results[i]) : t.session.last_results).filter((x): x is string => !!x);

  async function compareFlow(t: Turn, indexes: number[], ids = pointedAt(t, indexes)) {
    if (ids.length < 2) { searchFlow(t); return; }
    const left = stillForRent(t, ids);
    if (left.length < 2) { t.out.text = fill(COPY.need_two, { n: left.length }); return; }
    const some = indexes.length < 2 && left.length > COMPARE_MAX;
    if (some) t.out.text = [t.out.text, fill(COPY.compare_top, { k: COMPARE_MAX, n: left.length })].filter(Boolean).join(' ');
    const vs = screenViews(t, some ? left.slice(0, COMPARE_MAX) : left);
    const r = await compose(t, vs, vs[0], 'ok', undefined, false);
    t.out.comparison = { text: r.output.compare, table: vs.map((v) => ({ id: v.id, price_vnd: v.price_vnd, ...(v.distance && { km: v.distance.km }) })) };
  }

  /** Deposit / price offer: financial_legal, always blocked (spec §5.3). The gate records the rejection. */
  function financialFlow(t: Turn, kind: 'deposit' | 'price_offer') {
    try { d.gate.create(kind, { listing_id: t.session.focus_listing_id ?? t.session.last_results[0] ?? null }); } catch { /* blocked by design */ }
    t.out.text = COPY.financial_text;
    t.out.notices.push({ level: 'warn', text: COPY.financial_blocked });
  }

  function selectFlow(t: Turn, id: string | undefined) {
    const l = id ? d.svc.byId(id) : undefined;
    if (!id || !l) { t.out.text = COPY.select_missing; return; }
    t.focus = id;
    t.out.listings = [viewOf(t, l)];
    t.out.text = fill(COPY.select_done, { id });
    bookListing(t, id, null, t.session.last_results);
  }

  /**
   * "CN còn lịch không?": the free slots of one listing, offered as options. A question books nothing, saves no day and
   * leaves a waiting card alone; picking a slot is what moves the viewing.
   */
  function slotsFlow(t: Turn, id: string) {
    const l = d.svc.byId(id);
    if (!l) { t.out.text = COPY.select_missing; return; }
    stillForRent(t, [id]);
    t.focus = id;
    t.out.listings = [viewOf(t, l)];
    const day = t.askedDay;
    const free = availableSlots(l, null, t.now, commits.bookedKeys()).filter((s) => !day || s.startsWith(day)).slice(0, 6);
    if (free.length) {
      t.out.text = fill(day ? COPY.slots_on_day : COPY.slots_free, { id, n: free.length, date: day ? dayLabel(day) : '' });
      t.question = slotQuestion(COPY.pick_free_slot, free);
    } else if (!day || !(t.question = noSlotQuestion(t, id, day, t.session.last_results))) t.out.text = fill(COPY.booking_no_slots, { id });
  }

  /** Answer a question about one listing from its stored fields, 0 extra tokens. */
  function infoFlow(t: Turn, id: string, question: string, topic?: InfoTopic) {
    const l = d.svc.byId(id);
    if (!l) { t.out.text = COPY.select_missing; return; }
    const v = viewOf(t, l);
    stillForRent(t, [id]);
    t.focus = id;
    t.out.listings = [v];
    t.out.text = listingAnswer(v, question, topic);
  }

  /** The action needs one listing and the user did not say which: ask, offering the current list. */
  function askWhich(t: Turn) {
    t.out.text = t.offList ? COPY.select_missing : COPY.which_listing;
    t.question = pickQuestion([{ kind: 'unclear_reference' }], optionSource(t));
  }

  /** The action needs a result list and there is none: say so, and search right away when the brief is complete. */
  function needList(t: Turn, missingCriteria: boolean) {
    if (!missingCriteria) searchFlow(t);
    t.out.text = [COPY.need_list, t.out.text].filter(Boolean).join(' ');
  }

  /** Viewings of this user that are confirmed and still ahead, oldest first. */
  const upcoming = (t: Turn) => commits.bookings(t.viewer.user_id).filter((b) => new Date(b.slot) > t.now);
  const past = (t: Turn) => commits.bookings(t.viewer.user_id).filter((b) => new Date(b.slot) <= t.now);

  /**
   * "Xong chưa?": answered from what was carried out and what still waits at the gate, never from the model.
   * Nothing is created, carried out or searched here.
   */
  function statusFlow(t: Turn) {
    const sent = commits.messages(t.viewer.user_id);
    const booked = upcoming(t).slice(-3);
    const pending = d.gate.listPending();
    const lines = [
      ...booked.map((b) => fill(sent.some((m) => m.listing_id === b.listing_id) ? COPY.status_booked_sent : COPY.done_booked, { id: b.listing_id, slot: slotLabel(b.slot) })),
      ...(sent.length && !booked.some((b) => b.listing_id === sent.at(-1)!.listing_id) ? [fill(COPY.done_message, { id: sent.at(-1)!.listing_id })] : []),
      ...booked.filter((b) => { const l = d.svc.byId(b.listing_id); return !l || !isForRent(l); }).map((b) => fill(COPY.status_gone, { id: b.listing_id })),
      ...past(t).slice(-1).filter((p) => !booked.some((b) => b.listing_id === p.listing_id)).map((p) => fill(COPY.status_over, { id: p.listing_id, slot: slotLabel(p.slot) })),
      ...pending.filter((c) => c.action === 'book_viewing').map((c) => fill(d.gate.expired(c) ? COPY.status_expired_book : COPY.status_wait_book, { id: String(c.params.listing_id), slot: slotLabel(String(c.params.slot)) })),
      // The message of an expired booking comes back with the new booking card.
      ...pending.filter((c) => c.action === 'send_message' && !pending.some((b) => b.id === c.linked_to && d.gate.expired(b)))
        .map((c) => fill(d.gate.expired(c) ? COPY.status_expired_message : COPY.status_wait_message, { id: String(c.params.listing_id) })),
    ];
    if (lines.length) { t.out.text = lines.join(' '); return; }
    // Nothing to report on. "mấy căn hôm trước còn không" read as a status question can only be about the listings:
    // with criteria saved, the ones that still match are shown under the plain answer.
    if (!HOME_KEYS.some((k) => valueOf(t.brief, k) != null)) { t.out.text = COPY.status_none; return; }
    searchFlow(t, SEARCH_SHOW, REQUIRED_FOR_SEARCH.some((k) => valueOf(t.brief, k) == null));
    t.out.text = `${COPY.status_nothing} ${t.out.text ?? ''}`.trim();
  }

  /**
   * "Huỷ lịch đó giúp mình": a card that still waits is dropped (nothing was committed). A confirmed viewing is not
   * undone here: there is no cancel action at the gate, so it is named and the user is told how to proceed.
   */
  function cancelFlow(t: Turn) {
    const waiting = d.gate.listPending().filter((c) => c.action === 'book_viewing');
    const lines = [
      ...waiting.map((c) => fill(COPY.cancel_card, { id: String(c.params.listing_id), slot: slotLabel(String(c.params.slot)) })),
      ...upcoming(t).slice(-3).map((b) => fill(COPY.cancel_confirmed, { id: b.listing_id, slot: slotLabel(b.slot) })),
    ];
    for (const c of waiting) d.gate.cancel(c.id);
    t.out.text = lines.length ? lines.join(' ') : COPY.cancel_none;
  }

  function briefText(t: Turn): string {
    const list = BRIEF_KEYS.filter((k) => valueOf(t.brief, k) != null).map((k) => `${CRITERION_LABEL[k]} ${displayValue(k, valueOf(t.brief, k), undefined, t.now)}`);
    return list.length ? fill(COPY.brief_current, { list: list.join('; ') }) : COPY.brief_empty;
  }

  function newListingsFlow(t: Turn) {
    const { seen_ids, last_search_at } = briefs.getState(t.viewer.user_id);
    const missing = REQUIRED_FOR_SEARCH.some((k) => valueOf(t.brief, k) == null);
    if (!last_search_at) { searchFlow(t, SEARCH_SHOW, missing); return; } // no earlier search to compare with
    const seen = new Set(seen_ids); const known = new Set(briefs.knownIds(t.viewer.user_id) ?? d.svc.all().map((l) => l.id));
    const s = search(t);
    // A home is new when none of its postings existed at the last search, or it was posted since (never "in the future").
    const postedSince = (id: string) => { const at = Date.parse(d.svc.byId(id)?.posted_at ?? ''); return at > Date.parse(last_search_at) && at <= t.now.getTime(); };
    const postings = (r: Ranked) => s.groups.get(r.listing.id)?.merged_ids ?? [r.listing.id];
    const fresh = s.ranked.filter((r) => postings(r).every((id) => !known.has(id) || postedSince(id)));
    const unseen = s.ranked.filter((r) => !postings(r).some((id) => seen.has(id)));
    const vs = views(t, s, (fresh.length ? fresh : unseen).slice(0, SEARCH_SHOW));
    t.out.listings = vs;
    if (vs.length) t.shown = vs.map((v) => v.id); // nothing to show: the list the user already has stays usable
    t.searched = true;
    if (!s.ranked.length) noResults(t);
    else t.out.text = fresh.length ? fill(COPY.new_found, { n: fresh.length }) : unseen.length ? fill(COPY.new_none_unseen, { n: unseen.length }) : COPY.new_none;
  }

  /** `about`: the listing this message is about (named, numbered or in focus), used when the plan does not search. */
  async function planFlow(t: Turn, plan: Plan, nlu: NluOutput, nluTokens: number, about?: string) {
    if (!validatePlan(plan).ok) { searchFlow(t); return; }
    plans.save(plan, t.session.id, t.now.toISOString());
    t.out.plan_id = plan.plan_id;
    const budget = createBudget(plan.total_budget); // the S1 handler reports the nlu tokens; runPlan adds them once
    const goals = plan.goals;
    const n = Number(goals.find((g) => g.startsWith('rank:'))?.split(':')[1]) || DEFAULT_N;
    const bookGoal = goals.find((g) => g.startsWith('book'));
    const target = bookGoal?.split(':').slice(1).join(':') || 'best';
    const st: { s?: SearchResult; top: ListingView[]; best?: ListingView; slot?: string; message?: string; bookCard?: ConfirmationCard } = { top: [] };
    const date = viewingDate(t);
    const tokensOf = (ids: string[]) => d.telemetry.calls().filter((c) => ids.includes(c.call_id)).reduce((a, c) => a + c.input_tokens + c.output_tokens, 0);

    const has = (goal: string) => goals.some((g) => g.split(':')[0] === goal);
    // No search in this plan: what is compared or measured is what is on screen.
    if (!plan.subtasks.some((s) => blockOf(s) === 'search') && (has('compare') || has('distance'))) st.top = screenViews(t, stillForRent(t, pointedAt(t, nlu.refs.map((r) => r.index ?? -1))));
    /** Who the message is for: the listing decided on, the best of a new search, or the one this message is about. Never a guess. */
    const writeTo = () => { const shown = t.session.last_results; return st.best?.id ?? (st.s ? st.top[0]?.id : about ?? (shown.length === 1 || /\btot nhat\b/.test(fold(t.text)) ? shown[0] : undefined)); };

    const handlers: Record<string, (ctx: StepCtx) => Promise<StepResult>> = {};
    for (const sub of plan.subtasks) {
      const block = blockOf(sub);
      handlers[sub.id] = async (ctx): Promise<StepResult> => {
        switch (block) {
          case 'nlu': return { output: nlu, tokens: nluTokens };
          case 'brief_update': return { output: briefSummary(t.brief) };
          case 'search': {
            st.s = search(t);
            return st.s.ranked.length ? { output: { count: st.s.ranked.length } } : { output: { count: 0 }, replan: { trigger: 'no_results' } };
          }
          case 'rank': st.top = showResults(t, st.s!, n); return { output: st.top.map((v) => v.id) };
          case 'distance': return { output: st.top.map((v) => ({ id: v.id, ...(v.distance ?? { no_data: true }) })) };
          case 'slots': return { output: Object.fromEntries(st.top.map((v) => [v.id, slotsOf(v.id, date)])) };
          case 'decide': {
            const pool = st.top.length ? st.top : t.session.last_results.map((id) => d.svc.byId(id)).filter(Boolean).map((l) => viewOf(t, l!));
            const view = (id: string) => { const l = d.svc.byId(id); return l ? viewOf(t, l) : undefined; };
            const id = /^id:(.+)$/.exec(target)?.[1];
            const ref = /^ref:(\d+)$/.exec(target);
            // Searched in this plan: the target is read against the new list. Otherwise it is the listing the message is
            // about; "the best one" only when the user says so. Never a guess: no target means asking which.
            st.best = id ? view(id) : st.s ? (ref ? pool[Number(ref[1]) - 1] : pool[0])
              : about ? view(about) : /\btot nhat\b/.test(fold(t.text)) || pool.length === 1 ? pool[0] : undefined;
            if (!st.best) return { output: null, replan: { trigger: 'no_target' } };
            t.focus = st.best.id;
            if (stopped(t, 'book', st.best.id)) return { output: null, replan: { trigger: 'not_bookable' } };
            if (viewingOver(t, st.best.id)) return { output: null, replan: { trigger: 'viewing_over' } };
            if (!date) return { output: null, replan: { trigger: 'missing_date' } };
            const free = slotsOf(st.best.id, date);
            const slot = chooseSlot(t, free);
            if (!free.length) {
              const q = noSlotQuestion(t, st.best.id, date, pool.map((v) => v.id));
              return { output: null, replan: { trigger: 'best_no_slot_on_date', ...(q && { question: q }) } };
            }
            if (!slot) return { output: null, replan: { trigger: 'time_unavailable' } };
            st.slot = slot;
            return { output: { listing_id: st.best.id, slot } };
          }
          case 'compose': {
            const best = st.best ?? st.top.find((v) => v.id === writeTo()) ?? st.top[0];
            if (!best) return { output: null, status: 'skipped' };
            const r = await compose(t, st.top.length ? st.top : [best], best, ctx.pressure, sub.id, !!st.slot);
            st.message = r.output.message;
            if (st.top.length > 1) t.out.comparison = { text: r.output.compare, table: st.top.map((v) => ({ id: v.id, price_vnd: v.price_vnd, ...(v.distance && { km: v.distance.km }) })) };
            return { output: { source: r.source }, tokens: tokensOf(r.call_ids), status: r.degraded ? 'degraded' : 'done' };
          }
          case 'gate_book': {
            const cards = createCards(t, st.best!.id, st.slot!, null);
            st.bookCard = cards[0];
            return { output: st.bookCard.id };
          }
          case 'gate_message': {
            if (!st.bookCard) { // on its own: the conditions of a message, not those of a booking
              const to = writeTo();
              if (!to) { askWhich(t); t.resume = [DRAFT_GOAL]; return { output: null, status: 'skipped' }; }
              draftFlow(t, to, st.message);
              if (st.s) t.out.text = `${foundText(st.s)} ${t.out.text}`;
              return t.out.cards.length ? { output: t.out.cards.at(-1)!.id } : { output: null, status: 'skipped' };
            }
            if (!st.message) return { output: null, status: 'skipped' };
            const text_template = scrubPii(st.message).text.slice(0, 1000);
            const card = d.tools['gate.createConfirmation'].run({
              action: 'send_message', params: { listing_id: (st.best ?? st.top[0]).id, text_template, text: '' },
              ...(st.bookCard && { linked_to: st.bookCard.id }),
            }) as ConfirmationCard;
            t.out.cards.push(card);
            if (st.bookCard) t.out.text = fill(COPY.booking_ready, { id: st.best!.id, slot: slotLabel(st.slot!) });
            return { output: card.id };
          }
        }
        return { output: null };
      };
    }
    const r = await runPlan(plan, handlers, { budget, onUpdate: (s: Subtask) => plans.updateSubtask(plan.plan_id, s) });
    if (r.replan?.question) t.question = r.replan.question as Question;
    const trigger = r.replan?.trigger;
    if (st.s && !st.s.ranked.length) { noResults(t); t.resume = goals; }
    else if (trigger === 'no_target') askWhich(t);
    // Already booked: the other half of the request still stands, unless the owner has been written to.
    else if (trigger === 'not_bookable' && has('draft_message') && upcoming(t).some((b) => b.listing_id === st.best!.id) && stillForRent(t, [st.best!.id]).length
      && !commits.messages(t.viewer.user_id).some((m) => m.listing_id === st.best!.id)) { const booked = t.out.text; draftFlow(t, st.best!.id); t.out.text = `${booked} ${t.out.text}`; }
    else if (!st.s && st.best && !t.question && (trigger === 'missing_date' || trigger === 'time_unavailable')) askViewing(t, st.best.id, trigger === 'missing_date' ? 'viewing_date' : 'viewing_time');
    else if (!t.out.text) t.out.text = t.out.listings?.length && st.s ? foundText(st.s, false, t.out.listings.length) : st.best ? fill(COPY.select_done, { id: st.best.id }) : COPY.result_none;
  }

  // ---------- quick replies ----------
  function answerQuestion(t: Turn, q: Question, value: string): 'book' | 'search' | 'none' | 'compare' {
    if (value.startsWith('book|')) {
      const [, id, slot] = value.split('|');
      bookListing(t, id, slot, t.session.last_results);
      return 'book';
    }
    const key = q.key as BriefKey | undefined;
    if (q.kind === 'conflict') {
      const keys = key ? [key] : BRIEF_KEYS.filter((k) => t.brief[k]?.pending_conflict);
      for (const k of keys) t.brief = resolveConflict(t.brief, k, value === 'new' || value === 'alt' ? value : 'old', t.now);
      return 'search';
    }
    if (q.kind === 'relax') {
      if (q.options.some((o) => o.value === value)) t.brief = applyChanges(t.brief, relaxChanges(value), t.now); // only what the server offered
      return 'search';
    }
    if (q.kind === 'stale_criterion' && key) {
      t.brief = value === 'remove' ? removeCriterion(t.brief, key) : confirmCriterion(t.brief, key, t.now);
      return 'search';
    }
    if (q.kind === 'vague_intent' && t.session.last_results.length) {
      if (value === 'compare') return 'compare';
      if (value === 'draft_message' || value === 'book') {
        const target = focusOf(t) ?? (t.session.last_results.length === 1 ? t.session.last_results[0] : undefined);
        if (!target) { askWhich(t); if (value === 'draft_message') t.resume = [DRAFT_GOAL]; }
        else if (value === 'draft_message') draftFlow(t, target);
        else bookListing(t, target, null, t.session.last_results);
        return 'none';
      }
      return 'search';
    }
    if (q.kind === 'unclear_reference') {
      if (!t.session.last_results.includes(value)) return 'search';
      const held = (q as Pending).resume_goals; const info = held?.find((g) => g.startsWith(INFO_GOAL));
      if (info) infoFlow(t, value, info.slice(INFO_GOAL.length), topicOf(held)); else if (held?.includes(DRAFT_GOAL)) draftFlow(t, value); else selectFlow(t, value);
      return 'none';
    }
    if (!key) return 'search';
    const items: BriefPatchItem[] = [];
    const item = (k: BriefKey, v: unknown) => items.push({ key: k, value: v, mode: 'explicit', source: 'quick_reply', raw: value });
    switch (key) {
      case 'areas': item(key, [normalizeArea(value) ?? value]); break;
      case 'budget_max_vnd': case 'budget_min_vnd': { const n = Number(value) || parseMoney(value)?.max; if (n) item(key, n); break; }
      case 'bedrooms': case 'size_min_m2': if (Number.isFinite(Number(value))) item(key, Number(value)); break;
      case 'viewing_time':
        if (/^\d{4}-\d{2}-\d{2}T/.test(value)) { item('viewing_date', value.slice(0, 10)); item('viewing_time', value.slice(11, 16)); }
        else { const r = resolveDateTime(value, t.now); if (r?.time) item(key, r.time); }
        break;
      case 'viewing_date': {
        const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : resolveDateTime(value, t.now)?.date;
        if (date) item(key, date);
        break;
      }
      default: item(key, value);
    }
    t.brief = applyPatch(t.brief, items, t.now).brief;
    if ((key === 'viewing_time' || key === 'viewing_date') && t.session.focus_listing_id) {
      const slot = /^\d{4}-\d{2}-\d{2}T/.test(value) ? value : null;
      bookListing(t, t.session.focus_listing_id, slot, t.session.last_results);
      return 'book';
    }
    return 'search';
  }

  /**
   * Route a turn's goals: a plan for ≥ 2 goals with the required criteria, otherwise a single flow.
   * Every intent must end in an answer (turn.test.ts runs all INTENTS); a question alone is not one.
   */
  async function runGoals(t: Turn, nlu: NluOutput, nluIds: string[], changed: BriefKey[]) {
    const { task_id } = d.telemetry.ctx();
    const session = t.session;
    const missingForSearch = detectAmbiguities({ brief: t.brief, required: REQUIRED_FOR_SEARCH, unresolvedRefs: [], lastResultsCount: 0, vague: [], intentUnknown: false })
      .some((a) => a.kind === 'missing_required');
    const nluTokens = d.telemetry.calls().filter((c) => nluIds.includes(c.call_id)).reduce((a, c) => a + c.input_tokens + c.output_tokens, 0);
    const results = session.last_results;
    const refIdx = nlu.refs.find((r) => r.index !== undefined && results[r.index])?.index;
    const { intent } = nlu;
    // The one listing this message is about: named by id or by its place in the list, else in focus, else the only one shown. Never a guess.
    const focus = focusOf(t) ?? (results.length === 1 ? results[0] : undefined);
    const target = t.named ?? (refIdx !== undefined ? results[refIdx] : t.unresolvedRefs.length ? undefined : focus);
    const homeChanged = changed.some((k) => !k.startsWith('viewing_'));
    // A listing pointed at on the current list is acted on as it is: searching again would only re-rank under the user's finger.
    const onList = (!!t.named || refIdx !== undefined) && !homeChanged;
    const viewingOnly = changed.length > 0 && !homeChanged;
    // Likewise a message that only sets the viewing day, with a list on screen and no word about searching.
    const sameList = onList || (viewingOnly && results.length > 0 && !/\b(?:tim|kiem|loc|search)\b/.test(fold(t.text)));
    // Choosing a listing leads to a viewing, whose card comes with the message to the owner: a message goal the model adds
    // to a choice is part of that, not a message on its own.
    const wantsBoth = nlu.goals.some((x) => x.startsWith('book'));
    const said = (sameList ? nlu.goals.filter((x) => !/^(?:search|rank)(?::|$)/.test(x)) : nlu.goals)
      .filter((x) => !(intent === 'select' && !wantsBoth && x.startsWith('draft_message')));
    // "…, đặt lịch xem căn tốt nhất" said with new criteria, or with nothing on screen, means the best of a search, even when
    // the model names no search. A listing the message points at ("căn đó", "căn 2", an id) is never replaced by one.
    const bestOfSearch = !sameList && (homeChanged || !results.length) && !t.named && !nlu.refs.length && !t.unresolvedRefs.length
      && said.some((x) => /^(?:book|draft_message):best$/.test(x)) && !said.some((x) => x.split(':')[0] === 'search');
    // New criteria and a listing named by its id ("2PN ... dưới 12 triệu, đặt lịch xem căn <mã>"): the criteria are
    // searched and saved, the card is for the listing named.
    const namedWithCriteria = !sameList && homeChanged && !!t.named && said.some((x) => /^(?:book|draft_message):id:/.test(x)) && !said.some((x) => x.split(':')[0] === 'search');
    const stated = bestOfSearch || namedWithCriteria ? ['search', ...said] : said;
    const plan = missingForSearch ? null : buildPlan({ task_id, goals: stated, ...(nluIds[0] && { nluCall: { call_id: nluIds[0], tokens: nluTokens } }) });
    // "list" only says the whole list is meant; what to do with it is still the intent's own goal.
    const goals = stated.some((x) => x !== 'list') ? stated : [...stated, GOAL_OF[intent] ?? ''];
    const g = new Set(goals.map((x) => x.split(':')[0]));
    const best = /\btot nhat\b/.test(fold(t.text)) ? results[0] : undefined;
    const answersViewing = viewingOnly && !!session.focus_listing_id && !!(session.pending_question as Question | null)?.key?.startsWith('viewing_');
    const acts = g.has('compare') || g.has('draft_message') || g.has('book') || intent === 'select' || intent === 'ask_listing_info' || t.unresolvedRefs.length > 0 || onList;
    // Only the place is news while a list is on screen: the question is how far these listings are, not which ones match.
    const placeOnly = results.length > 0 && changed.every((k) => k === 'landmark');
    t.sayDistance = placeOnly && t.places.length > 0;
    // "căn này gần chợ không" without data for the place is still answered from the listing itself.
    const aboutPlace = placeOnly && (intent === 'ask_listing_info' ? t.places.length > 0 : t.noPlace.length > 0 || t.places.length > 0 || (!!placeOf(t.brief) && g.has('distance')))
      && !['rank', 'book', 'draft_message'].some((x) => g.has(x)) && (!g.has('search') || g.has('distance'));
    // One listing is meant when the message gives its place or id, asks about a listing, or points at the one in view
    // ("căn này cách q1 bao xa": the model's reading; which listing that is, the session knows).
    const inView = nlu.refs.some((r) => r.by === 'current');
    const one = refIdx !== undefined || t.named || inView || intent === 'ask_listing_info' ? target : undefined;
    const several = pointedAt(t, nlu.refs.map((r) => r.index ?? -1));
    const compared = one && nlu.refs.length < 2 ? [one] : several;

    // Measuring or comparing "these listings" with none on screen: say so; a list made up for it would be arbitrary.
    const needsList = (intent === 'compare' || intent === 'ask_distance') && !g.has('search') && !results.length && changed.every((k) => k === 'landmark');
    if (intent === 'ask_status') statusFlow(t);
    else if (intent === 'cancel') cancelFlow(t);
    else if (intent === 'ask_slots') {
      // Which days and hours are free is a fact of one listing: the one meant, or a question which.
      if (target ?? best) slotsFlow(t, (target ?? best)!); else if (results.length) askWhich(t); else needList(t, missingForSearch);
    }
    else if (needsList && firstUnmet(g.has('distance') ? 'distance' : 'compare', { list: 0 })) needList(t, missingForSearch);
    else if (intent === 'new_listings') newListingsFlow(t); // before any search goal the model may have added
    else if (aboutPlace) {
      // Every place with data gets its distances; one without is said to be missing (added below), and is the whole answer
      // when it is the only one. The comparison has room for a single distance, so it is added for a single place only.
      if (t.noPlace.length && !t.places.length) { /* nothing to add */ }
      else if (!distanceFlow(t, compared)) searchFlow(t);
      else if (g.has('compare') && (t.shown?.length ?? 0) >= 2 && placesOf(t).length === 1 && !t.noPlace.length) await compareFlow(t, [], t.shown);
    }
    else if (intent === 'ask_distance' && results.length > 0 && !t.places.length && !t.noPlace.length && !placeOf(t.brief)) {
      // How far, with no place named now or before: ask where to, offering the places there is data for.
      t.out.text = fill(COPY.distance_where, { places: d.svc.places().slice(0, 6).map((p) => p.name).join(', ') });
    }
    else if (plan) await planFlow(t, plan, nlu, nluTokens, target);
    else if (answersViewing) selectFlow(t, target ?? session.focus_listing_id!);
    else if (viewingOnly && !g.has('compare') && !g.has('draft_message') && intent !== 'ask_listing_info') {
      // Only the viewing day or time was stated: that is about a viewing. Searching again would just repeat the list.
      if (target ?? best) selectFlow(t, target ?? best); else if (results.length) askWhich(t); else needList(t, missingForSearch);
    } else if (!onList && (g.has('search') || g.has('distance') || intent === 'search' || intent === 'refine' || homeChanged)) {
      const n = Number(nlu.goals.find((x) => x.startsWith('rank:'))?.split(':')[1]) || SEARCH_SHOW;
      searchFlow(t, n, missingForSearch);
    }
    // Someone whose criteria are saved also hears what is remembered ("bạn còn nhớ mình cần gì không").
    else if (intent === 'smalltalk') t.out.text = BRIEF_KEYS.some((k) => valueOf(t.brief, k) != null) ? `${COPY.smalltalk} ${briefText(t)}` : COPY.smalltalk;
    else if (intent === 'edit_brief' && !acts) t.out.text = briefText(t);
    else if (acts) {
      const action: Action = g.has('compare') ? 'compare' : g.has('draft_message') ? 'draft_message' : intent === 'ask_listing_info' ? 'ask_listing_info' : 'book';
      const which = target ?? (action === 'ask_listing_info' ? undefined : best);
      const need = firstUnmet(action, { list: results.length, listing: !!which });
      // "căn nào cho nuôi mèo?": a question asked of every listing shown, or of the several the message points at (two
      // listings of one owner). One listing pointed at — by number, id, owner or "căn đó" — is answered alone, as before.
      const pointed = [...new Set(nlu.refs.flatMap((r) => (r.index !== undefined && results[r.index] ? [results[r.index]] : [])))];
      const wholeList = !nlu.refs.length && !t.unresolvedRefs.length && results.length > 1 && (g.has('list') || /\bcan nao\b|\b(?:nhung|may|cac) can\b/.test(fold(t.text)));
      const many = action !== 'ask_listing_info' || t.named ? [] : pointed.length > 1 ? pointed : wholeList ? results : [];
      const listText = many.length > 1 ? listAnswer(stillForRent(t, many).flatMap((id) => { const l = d.svc.byId(id); return l ? [viewOf(t, l)] : []; }), t.text, many !== results, nlu.topic) : null;
      if (listText) t.out.text = listText;
      else if (need === 'list') needList(t, missingForSearch);
      else if (need === 'two_listings') t.out.text = fill(COPY.need_two, { n: results.length });
      else if (need === 'listing') {
        askWhich(t); // the answer goes on with what was asked, not always with a booking
        // Asked "which listing?" a second time: the question first asked is still the one to answer, unless this message asks another.
        const before = (t.session.pending_question as Pending | null)?.resume_goals; const held = before?.find((x) => x.startsWith(INFO_GOAL));
        const again = held && !hasTopic(t.text, nlu.topic), topic = again ? topicOf(before) : nlu.topic;
        if (action === 'ask_listing_info') t.resume = [again ? held : INFO_GOAL + t.text, ...(topic ? [TOPIC_GOAL + topic] : [])]; else if (action === 'draft_message') t.resume = [DRAFT_GOAL];
      } else if (action === 'compare') await compareFlow(t, nlu.refs.map((r) => r.index ?? -1));
      else if (action === 'draft_message') draftFlow(t, which);
      else if (action === 'ask_listing_info') infoFlow(t, which!, t.text, nlu.topic);
      else selectFlow(t, which);
    } else if (!t.noPlace.length) { t.out.text = COPY.unknown_intent; t.intentUnknown = true; }
  }

  /** The focused listing, only while it is still in the list the user sees. */
  const focusOf = (t: Turn) => t.session.last_results.find((id) => id === t.session.focus_listing_id);
  /** What is on screen, for the model: without it "these listings" and a new search read the same. */
  function screenState(t: Turn): ScreenState {
    const slot = d.gate.listPending().find((c) => c.action === 'book_viewing')?.params.slot;
    const focus = t.session.last_results.indexOf(t.session.focus_listing_id ?? '') + 1;
    const booked = upcoming(t).at(-1)?.slot;
    const owners = t.session.last_results.map((id) => d.svc.byId(id)?.contact.name ?? '');
    return { list: t.session.last_results.length, ...(focus > 0 && { focus }), ...(typeof slot === 'string' && { card: slotLabel(slot) }), ...(booked && { booked: slotLabel(booked) }), ...(owners.length && { owners }) };
  }

  /**
   * Criteria the pending question asks about: stating one of them in words answers it, so it is applied directly
   * instead of raising the same old/new question again. After "no results" any criterion is an answer.
   */
  const askedKeys = (t: Turn, q: Pending | null): BriefKey[] =>
    q?.kind === 'relax' ? [...BRIEF_KEYS]
      : q?.kind !== 'conflict' ? [] : q.key ? [q.key as BriefKey] : BRIEF_KEYS.filter((k) => t.brief[k]?.pending_conflict);

  /** The option the model says the user chose (unless a stated value contradicts it), and what else the message states. */
  function chosenOption(t: Turn, nlu: NluOutput, q: Pending | null, items: BriefPatchItem[]): { value: string; rest: BriefPatchItem[] } | undefined {
    const value = q && nlu.answer && !NOT_AN_ANSWER.has(nlu.intent) ? q.options[nlu.answer - 1]?.value : undefined;
    if (!q || value === undefined) return undefined;
    // The menu of actions, and a message that states its own action or listing ("đặt lịch căn 1 sáng thứ 7"): the message is what to do.
    if (q.kind === 'vague_intent' && (nlu.goals.length || nlu.refs.length || items.length)) return undefined;
    // A bare number that is neither the option's place nor in its label does not say that option ("12" is not "2 phòng ngủ").
    const bare = /^\s*(\d+)\s*$/.exec(t.text)?.[1];
    if (bare && Number(bare) !== nlu.answer && !new RegExp(`(?<!\\d)${bare}(?!\\d)`).test(q.options[nlu.answer! - 1]?.label ?? '')) return undefined;
    const keys = q.key ? [q.key as BriefKey] : askedKeys(t, q);
    const offered = (k: BriefKey): unknown[] => (q.kind === 'conflict' ? [t.brief[k]?.value, t.brief[k]?.pending_conflict?.value, t.brief[k]?.pending_conflict?.alt]
      : q.kind === 'relax' ? relaxChanges(value).filter((c) => c.key === k).map((c) => c.value) : []);
    const agrees = items.filter((i) => i.mode === 'explicit' && keys.includes(i.key)).every((i) => offered(i.key).some((v) => sameValue(v, i.value)));
    return agrees ? { value, rest: items.filter((i) => !keys.includes(i.key)) } : undefined;
  }

  // ---------- the turn ----------
  async function handleTurn(req: ChatRequest): Promise<ChatResponse> {
    const t0 = performance.now();
    const turn = d.telemetry.nextTurn();
    const { task_id } = d.telemetry.ctx();
    const viewer = d.viewer();
    const now = d.clock();
    const session = sessions.current(viewer.user_id, now.toISOString());
    const text = scrubPii(req.text ?? '').text.trim();
    const t: Turn = {
      text, noPlace: [], places: [], replaced: [], viewer, now, session, brief: refreshStale(briefs.load(viewer.user_id), now),
      out: { assumptions: [], notices: [], cards: [] }, vague: [], unresolvedRefs: [], intentUnknown: false,
      cardCreated: false, searched: false,
    };
    const pending = session.pending_question as Pending | null;
    let quick = req.quick_reply && pending && pending.id === req.quick_reply.question_id
      && pending.options.some((o) => o.value === req.quick_reply!.value) ? req.quick_reply : undefined; // only what was offered
    // "Dùng lại …": only a value the last reply offered, so a client cannot write anything else through it.
    const backs = (sessions.messages(session.id).filter((m) => m.role === 'assistant').at(-1)?.blocks ?? []).flatMap((b) => (b.type === 'assumptions' ? b.items : [])).filter((a) => a.undo);
    let undo = req.quick_reply && backs.find((a) => req.quick_reply!.question_id === `undo:${a.key}` && a.undo!.value === req.quick_reply!.value);
    const userText = undo ? undo.undo!.label : quick ? (pending!.options.find((o) => o.value === quick!.value)?.label ?? quick.value) : text || req.quick_reply?.value || '';
    sessions.addMessage(session.id, 'user', scrubPii(userText).text, null, now.toISOString());

    let nlu: NluOutput | null = null;
    let nluIds: string[] = [];
    if (undo) nlu = { intent: 'edit_brief', goals: ['search'], patch: [], refs: [], places_raw: [], vague: [] };
    else if (!quick && text) {
      const off = (s: Step) => !!d.disabledSteps?.has(s);
      const fin = off('finance') ? null : detectFinancial(text);
      const fp = fin || off('shortcuts') ? null : fastPath(text, { lastResults: session.last_results, ...(pending && { pendingQuestion: pending }) });
      if (fin) financialFlow(t, fin);
      else if (fp?.kind === 'answer') quick = { question_id: fp.question_id, value: fp.value };
      else if (fp?.kind === 'select') selectFlow(t, session.last_results[fp.index]);
      else if (fp?.kind === 'new_listings') newListingsFlow(t);
      else if (fp?.kind === 'patch') nlu = { intent: 'edit_brief', goals: ['search'], patch: fp.items.map((i) => ({ ...i, mode: 'explicit' as const })), refs: [], places_raw: [], vague: [] };
      else {
        const r = await runNlu(llm, { text, briefSummary: briefSummary(t.brief), recent: sessions.recentUserTexts(session.id, 4).slice(0, -1), state: screenState(t),
          // The "Dùng lại …" buttons of the last reply are options too: "thôi giữ như cũ" picks one like a click would.
          ...((pending || backs.length) && { pending: { question: pending?.text ?? '', options: [...(pending?.options ?? []).map((o) => o.label), ...backs.map((a) => a.undo!.label)] } }) });
        // What the message states outright (which listing, which day, how many, what is ruled out) is read by code and wins.
        const rec: ReturnType<typeof reconcile> = off('reconcile') ? { nlu: r.output } : reconcile(r.output, text, {
          lastResults: session.last_results, owners: session.last_results.flatMap((id) => { const l = d.svc.byId(id); return l ? [{ id, name: l.contact.name }] : []; }), listingIds: d.svc.all().filter((l) => l.status.trim().toLowerCase() === 'active').map((l) => l.id), places: d.svc.places(),
          booking: !!pending?.key?.startsWith('viewing_') || d.gate.listPending().some((c) => c.action === 'book_viewing'),
          askingWhen: !!pending?.key?.startsWith('viewing_'), ...(pending?.key && { asked: pending.key }),
          hasStatus: d.gate.listPending().length > 0 || commits.bookings(t.viewer.user_id).length > 0 || commits.messages(t.viewer.user_id).length > 0,
        });
        nlu = rec.nlu; nluIds = r.call_ids;
        // Kept for the log: what was read and what code made of it. Scrubbed again: the model's words are not ours.
        const mock = d.telemetry.calls().some((c) => c.call_id === r.call_ids.at(-1) && c.usage_source === 'mock');
        readings.save(d.telemetry.ctx().task_id, turn, r.source === 'rule' ? 'rule' : mock ? 'mock' : 'model', scrubPii(JSON.stringify(r.output)).text, scrubPii(JSON.stringify(rec.nlu)).text);
        // A question about what was done states nothing new, whatever else the model put next to the label.
        // Asking to cancel a viewing likewise, also when the model filed it under another label with a goal of its own ("cancel_booking").
        if (nlu.intent === 'cancel' || nlu.goals.some((x) => x.startsWith('cancel'))) nlu = { ...nlu, intent: 'cancel' };
        if (nlu.intent === 'ask_status' || nlu.intent === 'cancel') nlu = { ...nlu, goals: [], patch: [], refs: [], vague: [], places_raw: [] };
        // Likewise a question about free viewing slots states a day or hour at most, and one about distance a place.
        const only = (keep: (k: string) => boolean) => ({ patch: nlu!.patch.filter((p) => keep(p.key)), vague: nlu!.vague.filter((v) => keep(v.key)) });
        if (nlu.intent === 'ask_slots') nlu = { ...nlu, goals: [], places_raw: [], ...only((k) => k.startsWith('viewing_')) };
        if (nlu.intent === 'ask_distance') nlu = { ...nlu, goals: ['distance'], ...only((k) => k === 'landmark') };
        if (r.failed) t.out.notices.push({ level: 'warn', text: COPY.llm_degraded });
        if (rec.named) t.named = rec.named;
        // The option picked is a "Dùng lại …" button, and the message states nothing of its own: the same as a click on it.
        const back = nlu.answer && !NOT_AN_ANSWER.has(nlu.intent) ? backs[nlu.answer - 1 - (pending?.options.length ?? 0)] : undefined;
        if (back && !nlu.goals.length && !nlu.refs.length && !nlu.patch.length && !nlu.places_raw.length) {
          undo = back; nlu = { intent: 'edit_brief', goals: ['search'], patch: [], refs: [], places_raw: [], vague: [] };
        }
      }
    }

    const read = nlu && normalizePatch(nlu, now, d.svc.places());
    // A question about one listing ("căn 3 nuôi chó được không") is not a new wish: it changes no saved criterion.
    const norm = read && nlu?.intent === 'ask_listing_info' ? { ...read, items: read.items.filter((i) => i.key.startsWith('viewing_')), vague: [], exclude: [] } : read;
    // The app asked when to view and offered free slots; the message is a day and nothing else, and exactly one of the slots
    // falls on it: that slot is the answer, whatever the model called the message ("thứ 7" labelled a question about
    // slots). With any other word in it ("thứ 7 còn giờ nào") the model's reading of a question stands.
    const slotOf = (v: string) => (v.startsWith('book|') ? v.split('|')[2] ?? '' : v);
    const offered = pending?.key?.startsWith('viewing_') ? pending.options.filter((x) => /^\d{4}-\d\d-\d\dT/.test(slotOf(x.value))) : [];
    if (norm && nlu?.intent === 'ask_slots' && offered.length && !quick) {
      const day = norm.items.find((i) => i.key === 'viewing_date')?.value;
      const words = nlu.patch.find((p) => p.key === 'viewing_date')?.raw ?? '';
      const bare = !!words && !fold(t.text).replace(fold(words), '').replace(/[^a-z0-9]/g, '');
      const onDay = bare && typeof day === 'string' ? offered.filter((x) => slotOf(x.value).startsWith(day)) : [];
      if (onDay.length === 1) { quick = { question_id: pending!.id, value: onDay[0].value }; norm.items = []; norm.vague = []; }
    }
    // Nor is a question about free slots: the day it asks about is answered, not saved as the day wanted.
    if (norm && nlu?.intent === 'ask_slots' && !quick) {
      const day = norm.items.find((i) => i.key === 'viewing_date')?.value;
      if (typeof day === 'string') t.askedDay = day;
      norm.items = []; norm.vague = []; norm.exclude = [];
    }
    if (undo && norm) norm.items.push({ key: undo.key as BriefKey, value: JSON.parse(undo.undo!.value), mode: 'explicit', source: 'user_message' });
    // "trừ Quận 7": narrow what was chosen, or start from every district that has listings.
    if (norm?.exclude.length && !norm.items.some((i) => i.key === 'areas')) {
      const current = valueOf(t.brief, 'areas');
      const chosen = Array.isArray(current) && current.length ? (current as string[]) : null;
      const left = (chosen ?? optionSource(t).areasWithListings).filter((a) => !norm.exclude.includes(normalizeArea(a) ?? a));
      if (left.length && (!chosen || left.length < chosen.length)) norm.items.push({ key: 'areas', value: left, mode: 'explicit', source: 'user_message' });
    }
    const chosen = nlu && norm ? chosenOption(t, nlu, pending, norm.items) : undefined;
    if (chosen) quick = { question_id: pending!.id, value: chosen.value };

    if (quick) {
      const before = t.brief;
      if (chosen) { const rest = applyPatch(t.brief, chosen.rest, now); t.brief = rest.brief; t.replaced = rest.replaced; }
      const next = answerQuestion(t, pending!, quick.value);
      // The model read the choice from free words: show what was understood, so a wrong reading can be fixed.
      if (chosen) {
        for (const k of BRIEF_KEYS) if (t.brief[k] && t.brief[k] !== before[k] && !t.brief[k]!.pending_conflict) assume(t, k, `${CRITERION_LABEL[k]}: ${displayValue(k, t.brief[k]!.value, t.brief[k]!.raw, now)}`);
      }
      const resume = pending!.resume_goals;
      if (next === 'search' && BRIEF_KEYS.some((k) => t.brief[k]?.pending_conflict)) {
        t.resume = resume ?? []; t.out.text = COPY.conflict_hold; // another conflict is still open: it is asked next
      } else if (next === 'search') {
        await runOrRebook(t, before, resume ?? [], () => (resume
          ? runGoals(t, { intent: 'search', goals: resume, patch: [], refs: [], places_raw: [], vague: [] }, [], ['areas']) // the settled criteria count as changed
          : searchFlow(t)));
      }
      else if (next === 'compare') await compareFlow(t, []);
    } else if (nlu && norm) {
      // The user did say something about a saved criterion, but the value is only a reading of it ("chục triệu") or not decided
      // yet ("10 hay 13 triệu"): it raises the old/new question. Anything stated outright replaces the saved value.
      const saved = (key: BriefKey) => ['confirmed', 'stale'].includes(t.brief[key]?.status ?? '');
      const before = t.brief;
      const asked = undo ? [] : askedKeys(t, pending);
      const says = (key: BriefKey) => norm.items.some((i) => i.key === key);
      t.when = says('viewing_time') ? 'hour' : says('viewing_date') ? 'day' : undefined;
      const weighing = undecidedAmounts(text);
      /** The two amounts being weighed, leaving out the one already saved. */
      const weighed = (key: BriefKey) => {
        const [a, b] = (key.startsWith('budget_') && weighing ? weighing : []).filter((v) => v !== t.brief[key]?.value);
        return a === undefined ? {} : b === undefined ? { value: a } : { value: b, alt: a };
      };
      const unsure = (key: BriefKey) => norm.guessed.includes(key) || (key.startsWith('budget_') && weighing !== null);
      // Asking how far the listings on screen are from a place is not a wish to search near it: it never replaces a saved one.
      const wanted = new Set([nlu.intent, ...nlu.goals.map((x) => x.split(':')[0])]);
      const onlyAsks = session.last_results.length > 0 && (wanted.has('distance') || (wanted.has('compare') && !wanted.has('search') && !wanted.has('refine')))
        && !['rank', 'book', 'draft_message'].some((x) => wanted.has(x));
      const items = norm.items.map((i) => (i.key === 'landmark' && onlyAsks ? { ...i, mode: 'inferred' as const } : i))
        .map((i) => (norm.rewritten.includes(i.key) && saved(i.key) ? { ...i, mode: 'explicit' as const } : i)) // the user did say it: it replaces the saved value
        .map((i) => (unsure(i.key) && saved(i.key) ? { ...i, mode: 'explicit' as const, guess: true, ...weighed(i.key) } : i))
        .map((i) => (i.mode === 'explicit' && asked.includes(i.key) ? { ...i, source: 'quick_reply' as const } : i));
      const applied = applyPatch(t.brief, items, now);
      t.brief = applied.brief;
      t.replaced = applied.replaced;
      t.vague = norm.vague;
      // The held question was answered in words: do what was on hold too, unless this message asks for that kind of goal itself.
      if (applied.changed.some((k) => asked.includes(k))) {
        const kinds = new Set(nlu.goals.map((x) => x.split(':')[0]));
        nlu = { ...nlu, goals: [...nlu.goals, ...(pending?.resume_goals ?? []).filter((x) => !kinds.has(x.split(':')[0]))] };
      }
      for (const key of applied.changed) {
        if (applied.conflicts.includes(key)) continue; // not applied yet: never state it as an assumption
        const it = norm.items.find((i) => i.key === key);
        if (!it) continue;
        const shown = displayValue(key, it.value, it.raw, now);
        const said = key === 'areas' && norm.exclude.length ? fill(COPY.value_except, { value: shown, excluded: norm.exclude.join(', ') }) : shown;
        assume(t, key, `${CRITERION_LABEL[key]}: ${norm.guessed.includes(key) || norm.rewritten.includes(key) ? fill(COPY.value_guess, { value: shown, raw: it.raw ?? '' }) : said}`);
      }
      // "căn này gần chợ không": no place to measure to, but an amenity the listings state. Read as a distance question
      // with nowhere else to measure, it is a question about the listings.
      t.noPlace = norm.noDataPlaces.filter((raw) => !partOfAmenity(text, raw));
      t.places = norm.places;
      if (t.noPlace.length < norm.noDataPlaces.length && !t.noPlace.length && !t.places.length && nlu.intent === 'ask_distance') {
        nlu = { ...nlu, intent: 'ask_listing_info', goals: nlu.goals.filter((x) => x === 'list') };
      }
      // A day that cannot be read ("31/2", "qua Tết") is said so instead of being dropped in silence.
      for (const v of norm.vague) if (v.key === 'viewing_date' && isUnread(resolveDateTime(v.raw, now)?.date, now)) {
        t.badDay = true; t.when ??= 'day';
        t.out.notices.push({ level: 'warn', text: fill(COPY.date_unread, { raw: v.raw.replace(/\?/g, '') }) });
      }
      // "lấy căn của chị Lan" when she has two on screen: one listing is needed, so the app asks which of the two.
      const sameOwner = [...new Set(nlu.refs.flatMap((r) => (r.by === 'owner' && r.index !== undefined && session.last_results[r.index] ? [session.last_results[r.index]] : [])))];
      if (sameOwner.length > 1 && nlu.intent !== 'ask_listing_info' && nlu.intent !== 'compare' && !nlu.goals.includes('compare')) {
        t.among = sameOwner;
        nlu = { ...nlu, refs: nlu.refs.filter((r) => r.by !== 'owner').concat({ raw: nlu.refs.find((r) => r.by === 'owner')!.raw, by: 'other' }) };
      }
      for (const ref of nlu.refs) {
        // no number said: the listing in focus, else ask. A listing only described ("căn 7,5 triệu", an owner not on screen) is never taken for the one in focus.
        const known = ref.index !== undefined ? !!session.last_results[ref.index] : ref.by !== 'other' && (!!focusOf(t) || session.last_results.length === 1);
        if (known) continue;
        t.unresolvedRefs.push(ref.raw);
        if (ref.index !== undefined) t.offList = true;
      }

      // A conflict with the saved brief: run nothing on stale values; ask once, hold the goals (spec §8.4 replan_if).
      if (applied.conflicts.length) { t.resume = nlu.goals; t.out.text = COPY.conflict_hold; }
      else { const n = nlu; await runOrRebook(t, before, n.goals, () => runGoals(t, n, nluIds, applied.changed)); }
      // What was asked comes first: a place without data is the answer, not a footnote under the listings — unless the
      // distances to another place were asked too and are already stated.
      const missing = t.noPlace.map((raw) => fill(COPY.no_place, { raw }));
      if (missing.length) t.out.text = (t.places.length ? [t.out.text, ...missing] : [...missing, t.out.text]).filter(Boolean).join(' ');
    }

    tellReplaced(t);

    // ≤ 1 question: a flow's own question wins; otherwise the clarify module picks one.
    if (t.question === undefined || t.question === null) {
      const ambs = detectAmbiguities({
        brief: t.brief, required: REQUIRED_FOR_SEARCH, unresolvedRefs: t.unresolvedRefs,
        lastResultsCount: session.last_results.length, vague: t.vague, intentUnknown: t.intentUnknown,
      });
      t.question = pickQuestion(ambs, optionSource(t));
    }
    // Asked which listing when only a few can be meant: offer those, numbered as on screen.
    if (t.among && t.question?.id.startsWith('unclear_reference')) {
      const options = t.question.options.filter((x) => t.among!.includes(x.value));
      if (options.length > 1) t.question = { ...t.question, text: fill(COPY.unclear_ref_among, { n: options.length }), options };
    }
    t.out.question = t.question ?? null;

    briefs.save(viewer.user_id, t.brief);
    if (t.searched) briefs.recordSearch(viewer.user_id, t.shown ?? [], now.toISOString(), d.svc.all().filter((l) => l.status.trim().toLowerCase() === 'active').map((l) => l.id));
    sessions.update(session.id, {
      ...(t.shown && { last_results: t.shown }),
      ...(t.focus !== undefined && { focus_listing_id: t.focus }),
      pending_question: t.out.question ? { ...t.out.question, ...(t.resume && { resume_goals: t.resume }) } : null,
    });
    const blocks = renderBlocks(t.out);
    sessions.addMessage(session.id, 'assistant', t.out.text ?? '', blocks, now.toISOString());
    d.telemetry.finishTurn(Math.round(performance.now() - t0));

    const calls = d.telemetry.calls(task_id).filter((c) => c.turn === turn);
    return {
      turn, task_id, blocks, ...(t.out.plan_id && { plan_id: t.out.plan_id }),
      usage: { calls: calls.length, input_tokens: calls.reduce((a, c) => a + c.input_tokens, 0), output_tokens: calls.reduce((a, c) => a + c.output_tokens, 0) },
    };
  }

  function optionSource(t: Turn): OptionSource {
    const active = d.svc.all().filter((l) => l.status === 'active');
    // What the criteria known so far leave: the prices offered and the next question are about these homes, not the whole stock.
    const { budget_max_vnd: _max, budget_min_vnd: _min, ...others } = t.brief;
    const fitting = (brief: Brief) => filterListings(active, brief, t.now).map((c) => c.listing);
    const priced = fitting(others);
    const prices = (priced.length ? priced : active).map((l) => l.price_vnd).sort((a, b) => a - b);
    // Rounded outwards, so a handful of homes still gives distinct prices.
    const q = (p: number, round: (x: number) => number) => prices[round(p * (prices.length - 1))] ?? 0;
    const quantiles: [number, number, number] = [q(0.25, Math.floor), q(0.5, Math.round), q(0.75, Math.ceil)];
    /** How many of those homes an average answer to this question would rule out. */
    const prune = (key: string): number => {
      const left = fitting(t.brief); const n = left.length; if (!n) return 0;
      if (key === 'budget_max_vnd') return quantiles.reduce((a, max) => a + left.filter((l) => l.price_vnd > max).length, 0) / quantiles.length;
      const by = new Map<unknown, number>();
      for (const l of left) { const v = key === 'areas' ? normalizeArea(l.area) ?? l.area : key === 'bedrooms' ? l.bedrooms : null; by.set(v, (by.get(v) ?? 0) + 1); }
      return n - [...by.values()].reduce((a, c) => a + c * c, 0) / n;
    };
    const focus = t.focus ?? t.session.focus_listing_id;
    const date = viewingDate(t);
    const vagueDate = t.vague.find((v) => v.key === 'viewing_date');
    const r = vagueDate ? resolveDateTime(vagueDate.raw, t.now) : null;
    return {
      brief: t.brief,
      areasWithListings: [...new Set(active.map((l) => normalizeArea(l.area) ?? l.area))],
      priceQuantiles: quantiles,
      prune,
      bedroomValues: [...new Set(active.map((l) => l.bedrooms))].sort((a, b) => a - b),
      slots: focus ? slotsOf(focus, date) : [],
      lastResults: t.shown ?? t.session.last_results,
      ...(r?.date && !isUnread(r.date, t.now) && { dates: [r.date, ...(r.alt_date ? [r.alt_date] : [])] }),
      placeName,
    };
  }

  return {
    handleTurn,
    /**
     * A card is carried out by the gate, outside any chat turn. This puts what was done into the conversation, so the
     * user reads it and the transcript keeps it. A card that is not used says nothing.
     */
    confirmed(card: ConfirmationCard): AssistantBlock[] {
      if (card.status !== 'used') return [];
      const id = String(card.params.listing_id);
      const text = card.action === 'book_viewing' ? fill(COPY.done_booked, { id, slot: slotLabel(String(card.params.slot)) })
        : card.action === 'send_message' ? fill(COPY.done_message, { id }) : '';
      if (!text) return [];
      const blocks: AssistantBlock[] = [{ type: 'text', text }];
      const now = d.clock(); const at = now.toISOString(); const user = d.viewer().user_id;
      const clash = card.action === 'book_viewing' ? commits.bookings(user).find((b) => b.listing_id !== id && Math.abs(Date.parse(b.slot) - Date.parse(String(card.params.slot))) < CLASH_MS) : undefined;
      if (clash) blocks.push({ type: 'notice', level: 'warn', text: fill(COPY.time_clash, { id: clash.listing_id, slot: slotLabel(clash.slot) }) });
      const session = sessions.current(user, at);
      // A message alone is not a viewing yet: offer the next step, unless one of this listing is set or being prepared.
      const slots = card.action === 'send_message' && !card.linked_to ? slotsOf(id, null) : [];
      const viewing = commits.bookings(user).some((b) => b.listing_id === id && new Date(b.slot) > now)
        || d.gate.listPending().some((c) => c.action === 'book_viewing' && c.params.listing_id === id);
      if (slots.length && !viewing) {
        const q = slotQuestion(fill(COPY.offer_viewing, { id }), slots);
        blocks.push({ type: 'question', id: q.id, text: q.text, options: q.options });
        sessions.update(session.id, { focus_listing_id: id, pending_question: q });
      }
      sessions.addMessage(session.id, 'assistant', text, blocks, at);
      return blocks;
    },
    /** Short-term context resets; the Brief (long-term memory) is kept. */
    newSession() {
      const v = d.viewer();
      for (const c of d.gate.listPending()) d.gate.cancel(c.id); // §17.7: pending cards belong to the old conversation
      sessions.create(v.user_id, d.clock().toISOString());
    },
    /** Prompt cache must be dropped on import, reset and model change. */
    clearCache() { llm.clear(); },
    sessions, briefs, plans, commits, readings,
  };
}
export type Orchestrator = ReturnType<typeof createOrchestrator>;

/** Planner block of a subtask, from its agent (and the gate action). */
function blockOf(s: Subtask): string {
  switch (s.agent) {
    case 'model:nlu': return 'nlu';
    case 'code:brief': return 'brief_update';
    case 'code:search': return 'search';
    case 'code:rank': return 'rank';
    case 'code:geo': return 'distance';
    case 'code:slots': return 'slots';
    case 'code:decide': return 'decide';
    case 'model:composer': return 'compose';
    case 'gate': return s.done_when.args.action === 'send_message' ? 'gate_message' : 'gate_book';
    default: return 'unknown';
  }
}
