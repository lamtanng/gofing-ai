import type { NluOutput, Place } from '@gofind/shared/contracts';
import { resolveDateTime } from '@gofind/shared/normalize/date';
import { fold } from '@gofind/shared/normalize/text';
import { findAreasInText, normalizeArea, oneLetterApart, resolvePlace } from '../geo/area';
import { excludedAreas } from './exclude';
import { asksForNew } from './fastpath';
import { ruleParse } from './ruleParse';

export type ReconcileContext = {
  /** listing ids on screen, in order */
  lastResults: string[];
  /** every listing id that can be named */
  listingIds: string[];
  places: Place[];
  /** a booking card or a viewing question is open, so a bare day ("chủ nhật đi") is about the viewing */
  booking: boolean;
  /** owners of the listings on screen: "căn của chị Ngọc" with the name in full is looked up by code; the model, told the names, reads the other ways of saying it */
  owners?: { id: string; name: string }[];
  /** the criterion the app's open question asks for, if any */
  asked?: string;
  /** the app's open question is when to view */
  askingWhen?: boolean;
  /** a card waits, or a viewing or message was carried out: there is something a status question can be about */
  hasStatus?: boolean;
};

const EPOCH = new Date(0);

const NUM_WORD: Record<string, number> = { mot: 1, hai: 2, ba: 3, bon: 4, nam: 5 };
const BOOK_WORDS = /\b(?:dat lich|dat hen|hen xem|lich xem|xem nha|xem can|coi nha|coi can|qua xem|qua coi|di xem|book|viewing|dat (?:can|cai|luon)|(?:doi|chuyen) (?:sang|qua|lai|ngay|lich))\b/;
const ASKS_BOOKING = /\b(?:dat lich|dat hen|hen xem|book)\b/;
/** "huỷ đặt lịch", "đừng đặt lịch", "đã đặt lịch căn nào": about a booking, not a request for one. */
const NOT_A_REQUEST = /\b(?:huy|bo|dung|khoan|chua|khong|da)\s+(?:\w+\s+)?(?:dat lich|dat hen|hen xem|book)\b/;
/** Criteria whose words carry the value itself (a pet or a place may be only a hint of a wish). */
const SAID_OUTRIGHT = new Set(['budget_max_vnd', 'budget_min_vnd', 'areas', 'bedrooms', 'size_min_m2']);
/** "gần nhất", "xa hơn", "bao xa": how the question is asked, not where. */
const NOT_A_PLACE = /^(?:(?:gan|xa|nhat|hon|bao|nhieu|lau|khoang|cach|quang|duong)\s*)+$/;
const firmDate = (raw: string) => { const d = resolveDateTime(raw, EPOCH); return !!d?.date && !d.vague; };

/** The one listing on screen whose owner the message names; none when several owners share the name. */
function ownerNamed(f: string, owners: { id: string; name: string }[]): string | undefined {
  const hits = owners.filter((o) => { const n = fold(o.name.replace(/\(.*?\)/g, '')).trim(); return n.includes(' ') && ` ${f.replace(/[^a-z0-9]+/g, ' ')} `.includes(` ${n} `); });
  return hits.length === 1 ? hits[0].id : undefined;
}

/** The name an owner goes by: the last word ("Anh Tài" → "tài"), without a note in brackets. */
const givenName = (name: string) => name.replace(/\(.*?\)/g, ' ').trim().split(/\s+/).at(-1)?.toLowerCase().normalize('NFC') ?? '';
/**
 * Positions on screen of the listings whose owner these words name. Accents are compared as written ("Tài" is not "tại");
 * `loose` — for words the model itself called an owner — also tries without accents when that finds nothing.
 */
function ownedBy(words: string, ctx: ReconcileContext, loose: boolean): number[] {
  const hit = (norm: (s: string) => string) => {
    const said = new Set(words.toLowerCase().normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(norm));
    return (ctx.owners ?? []).flatMap((o) => { const g = norm(givenName(o.name)); const i = ctx.lastResults.indexOf(o.id); return g && i >= 0 && said.has(g) ? [i] : []; });
  };
  const exact = hit((s) => s);
  return exact.length || !loose ? exact : hit(fold);
}

/** "chọn 3 căn", "top 3": how many listings the message itself asks for. */
function statedCount(f: string): number | null {
  const m = /\btop\s*(\d{1,2})\b/.exec(f) ?? /(?<![\w.,])(\d{1,2}|mot|hai|ba|bon|nam)\s+(?:can|cai|lua chon|phuong an)\b/.exec(f);
  return m ? (/^\d+$/.test(m[1]) ? Number(m[1]) : NUM_WORD[m[1]]) : null;
}

/**
 * Check the model's reading against the message itself. What the words state outright — which listing ("căn 1", an id),
 * which day, how many, which districts are ruled out — is read by code and wins; what the message does not say (a
 * shortlist size, a place that is neither in the message nor in the data) is dropped. The model stays in charge of everything the rules cannot read.
 */
export function reconcile(nlu: NluOutput, text: string, ctx: ReconcileContext): { nlu: NluOutput; named?: string } {
  const f = fold(text);
  const code = ruleParse(text);

  // Which listing: an id wins, then a number read from the words, then the model's own reference.
  // Only ids with both a letter and a digit are read: a bare number or word is too easily something else.
  const ids = new Map(ctx.listingIds.filter((id) => /\p{L}/u.test(id) && /\d/.test(id)).map((id) => [id.toLowerCase(), id]));
  const named = (text.match(/[\p{L}\p{N}_-]+/gu) ?? []).map((w) => ids.get(w.toLowerCase())).find((id) => id !== undefined)
    ?? (code.refs.length ? undefined : ownerNamed(f, ctx.owners ?? []));
  // The model's own reference counts only when it is words of the message that are not the viewing day or time.
  // The day may be one only code read ("xem nhà thứ 7": the model saw a seventh listing).
  const when = [...nlu.patch, ...code.patch].filter((p) => p.key.startsWith('viewing_')).map((p) => fold(p.raw)).filter(Boolean);
  // "học Bách Khoa … gần trường" → the model says "trường Bách Khoa": its words are all in the message, in another order.
  const said = new Set(f.split(/[^a-z0-9]+/).filter(Boolean));
  // The model quotes the message with a typo put right ("căn 1" for "căng 1"): a word one letter off from a word of the
  // message is that word. Numbers and short words must match exactly.
  const heard = [...said].filter((w) => /^[a-z]{3,}$/.test(w));
  const near = (w: string) => said.has(w) || (/^[a-z]{3,}$/.test(w) && heard.some((s) => oneLetterApart(w, s)));
  const inWords = (r: string) => { const ws = r.split(/[^a-z0-9]+/).filter(Boolean); return ws.length > 1 && ws.every(near); };
  const pointsAt = (raw: string) => { const r = fold(raw).trim(); return !!r && (f.includes(r) || inWords(r)) && !when.some((w) => r.includes(w) || w.includes(r)); };
  // How the message points at a listing is the model's reading (`by`); which listing that is, code looks up. A position
  // counts when code reads a number in the words or the model calls it an order; an owner is found by name among the
  // owners on screen (the model does not count); "the one in view" and a description never carry a position.
  type Ref = NluOutput['refs'][number];
  const modelRefs = nlu.refs.filter((r) => r.by !== 'all' && pointsAt(r.raw)).flatMap((r): Ref[] => {
    const n = ruleParse(r.raw).refs[0]?.index;
    const owned = r.by === 'owner' ? [ownedBy(r.owner ?? '', ctx, true), ownedBy(r.raw, ctx, true)].find((at) => at.length) ?? [] : !r.by && n === undefined ? ownedBy(r.raw, ctx, false) : [];
    if (owned.length) return owned.map((index) => ({ raw: r.raw, by: 'owner' as const, index }));
    if (r.by === 'owner') return [{ raw: r.raw, by: 'other' as const }]; // an owner who is not on screen: nothing to answer with
    if (n !== undefined) return [{ raw: r.raw, ...(r.by && { by: r.by }), index: n }];
    if (r.by === 'order') return [{ raw: r.raw, by: r.by, ...(r.index !== undefined && { index: r.index }) }];
    return [{ raw: r.raw, ...(r.by && { by: r.by }) }];
  });
  const refs = named ? [] : [...code.refs, ...modelRefs].filter((r, i, all) => (r.index === undefined ? !code.refs.length : all.findIndex((x) => x.index === r.index) === i));
  // "căn nào cho nuôi mèo?": asked of every listing shown, unless the message also points at one.
  const everyListing = (nlu.refs.some((r) => r.by === 'all') || nlu.goals.includes('list')) && !named && !refs.length;
  const target = named ? `id:${named}` : code.refs.length && !/\btot nhat\b/.test(f) ? `ref:${code.refs[0].index! + 1}` : null;
  const count = statedCount(f);
  let goals = [...nlu.goals.filter((g) => g !== 'list'), ...(everyListing ? ['list'] : [])]
    .map((g) => (target && /^(?:book|draft_message)(?::|$)/.test(g) ? `${g.split(':')[0]}:${target}` : g))
    .filter((g) => !g.startsWith('rank:') || Number(g.slice(5)) === count);
  if (ASKS_BOOKING.test(f) && !NOT_A_REQUEST.test(f) && !['smalltalk', 'ask_listing_info', 'ask_status', 'ask_slots', 'ask_distance', 'cancel'].includes(nlu.intent) && !goals.some((g) => g.startsWith('book'))) {
    goals = [...goals, `book:${target ?? 'best'}`];
  }

  // The viewing day: said outright in a message about viewing, it is explicit whatever the model made of it.
  // A criterion is words of this message. One whose words are not here was copied from the brief or an earlier message,
  // or stands for something left unsaid: it is dropped, and what code itself reads for that key takes its place.
  const inMessage = (raw: string) => { const r = fold(raw).trim(); const ws = r.split(/[^a-z0-9]+/).filter(Boolean); return ws.length ? f.includes(r) || ws.every(near) : !r; };
  const kept = nlu.patch.filter((p) => inMessage(p.raw));
  const stray = new Set(nlu.patch.filter((p) => !inMessage(p.raw)).map((p) => p.key));
  let patch = [...kept, ...code.patch.filter((c) => stray.has(c.key) && !kept.some((p) => p.key === c.key))];
  let vague = nlu.vague;
  const own = patch.find((p) => p.key === 'viewing_date');
  const read = code.patch.find((p) => p.key === 'viewing_date');
  const hour = code.patch.find((p) => p.key === 'viewing_time');
  // "CN còn lịch k?" labelled a status question: a day or hour named while the app asks when to view, or with nothing
  // booked or waiting to report on, is a question about viewing slots.
  const slots = nlu.intent === 'ask_slots' || (nlu.intent === 'ask_status' && (!!hour || (!!read && firmDate(read.raw))) && (!!ctx.askingWhen || ctx.hasStatus === false));
  const aboutViewing = slots || ctx.booking || !!own || nlu.intent === 'book' || nlu.intent === 'select' || goals.some((g) => g.startsWith('book'))
    || vague.some((v) => v.key === 'viewing_date') || BOOK_WORDS.test(f);
  const day = own && firmDate(own.raw) && f.includes(fold(own.raw)) ? own.raw : aboutViewing && read && firmDate(read.raw) ? read.raw : null;
  if (day) {
    patch = [...patch.filter((p) => p.key !== 'viewing_date'), { key: 'viewing_date', raw: day, mode: 'explicit' }];
    vague = vague.filter((v) => v.key !== 'viewing_date');
  }
  if (aboutViewing && hour && !patch.some((p) => p.key === 'viewing_time')) patch = [...patch, { key: 'viewing_time', raw: hour.raw, mode: 'explicit' }];

  // The user's own words with a value in them are a statement, not a guess, even if the model called them inferred.
  // "2 người lớn và 1 bé" stays inferred: the room count is concluded from it.
  const saysValue = (key: string, raw: string) => !!raw && f.includes(raw) && (key !== 'bedrooms' || /phong|pn|studio/.test(raw));
  patch = patch.map((p) => (p.mode === 'inferred' && SAID_OUTRIGHT.has(p.key) && saysValue(p.key, fold(p.raw)) ? { ...p, mode: 'explicit' as const } : p));

  // "khoảng 10 củ" cut down to "10 củ" changes the amount: when the code's reading of the message contains the model's, it is used.
  const money = code.patch.find((p) => p.key.startsWith('budget_'));
  patch = patch.map((p) => (money && p.key.startsWith('budget_') && fold(p.raw) && fold(money.raw) !== fold(p.raw) && fold(money.raw).endsWith(fold(p.raw)) ? { ...p, raw: money.raw } : p));

  // Which words are a place is the model's reading. Code only checks facts: the words are in the message (or name a
  // place we have data for), say more than "gần nhất", and are not the district the same message asks to live in.
  const home = new Set(patch.filter((p) => p.key === 'areas').flatMap((p) => findAreasInText(p.raw)));
  const isPlace = (raw: string) => {
    const r = fold(raw).trim();
    const area = normalizeArea(raw);
    if (!r || NOT_A_PLACE.test(r) || (area && home.has(area))) return false;
    return 'place_id' in resolvePlace(raw, ctx.places) || f.includes(r) || inWords(r);
  };
  patch = patch.filter((p) => p.key !== 'landmark' || isPlace(p.raw));

  const inText = findAreasInText(text);
  const fromModel = (nlu.exclude_areas ?? []).map((a) => normalizeArea(a)).filter((a): a is string => !!a && inText.includes(a));
  const exclude = [...new Set([...excludedAreas(text), ...fromModel])];

  let intent: NluOutput['intent'] = slots ? 'ask_slots' : nlu.intent;
  if (asksForNew(text) && patch.every((p) => p.key.startsWith('viewing_'))) { intent = 'new_listings'; goals = []; patch = []; }
  // Read as small talk or not understood, with no criterion, while the words state a home criterion code can read
  // ("hai phòng nghen con"): that criterion is what the message says.
  const stated = code.patch.filter((p) => !p.key.startsWith('viewing_'));
  if ((intent === 'smalltalk' || intent === 'unknown') && stated.length && !refs.length && patch.every((p) => p.key.startsWith('viewing_'))) { intent = 'refine'; patch = [...patch, ...stated]; }
  // The app asked for the budget and the answer is a number and nothing else ("12"): that many million, shown as a reading.
  const bare = /^\s*(\d{1,3}(?:[.,]\d)?)\s*$/.exec(text)?.[1];
  const millions = bare ? Number(bare.replace(',', '.')) : 0;
  if ((ctx.asked === 'budget_max_vnd' || ctx.asked === 'budget_min_vnd') && millions >= 1 && millions <= 500 && !patch.some((p) => p.key.startsWith('budget_'))) {
    if (intent === 'smalltalk' || intent === 'unknown') intent = 'refine';
    patch = [...patch, { key: ctx.asked, raw: bare!, plain: `${bare} triệu`, mode: 'explicit' }];
  }

  const { exclude_areas: _model, ...rest } = nlu;
  return {
    nlu: { ...rest, intent, goals, patch, refs, vague, places_raw: nlu.places_raw.filter(isPlace), ...(exclude.length && { exclude_areas: exclude }) },
    ...(named && { named }),
  };
}
