import type { BriefKey, NluOutput } from '@gofind/shared/contracts';
import { parseMoney } from '@gofind/shared/normalize/money';
import { mentionsMorning, resolveDateTime } from '@gofind/shared/normalize/date';
import { findAreasInText } from '../geo/area';
import { asksForNew } from './fastpath';
import { canonicalText, foldSameLength } from './spans';
import { householdRooms } from './household';

type Patch = NluOutput['patch'][number];
type Span = { start: number; end: number };

const NUM_WORD: Record<string, number> = { mot: 1, hai: 2, ba: 3, bon: 4, nam: 5 };
const STOP = String.raw`(?=\s*(?:[,.;!?]|$|\s(?:roi|va|de|sau do|nhe|nha|giup|cho minh|voi)\b))`;

// All patterns run on the folded, same-length copy; spans are cut from the original text.
const MONEY = /(?<![\w.,])(?:(?:toi da|duoi|khong qua|max|tam|khoang|co|tu|tren|it nhat|toi thieu|ngan sach|gia)\s+)*\d+(?:[.,]\d+)?\s*(?:(?:-|den|toi)\s*\d+(?:[.,]\d+)?\s*)?(?:trieu|tr|cu|chai|ty|ti|nghin|ngan|k)(?:\d{1,3}(?![\d.,])|\s\d{1,3}(?=\s*(?:[,.;!?]|$)))?(?:\s+ruoi)?(?:\s+(?:tro len|tro xuong|do lai))?(?![a-z\d])/g;
const SIZE = /(?<![\w.,])((?:tu|tren|toi thieu|it nhat)\s+)?(\d+(?:[.,]\d+)?\s*(?:m2|m²|met vuong|m vuong))(?:\s+tro len)?/g;
const BEDROOMS = /(?<![\w.,])(?:(\d{1,2})|(mot|hai|ba|bon|nam))\s*(?:phong ngu|pn|phong)(?![a-z])|\bstudio\b/;
const PET = /\b(?:khong nuoi (?:thu cung|pet|cho|meo)|nuoi\s+(?:duoc\s+)?(?:con\s+)?((?:cho|meo|cun|thu cung|pet)(?:\s+(?:va|voi|,)\s*(?:cho|meo))?)|co\s+(?:nuoi\s+)?(?:con\s+|1 con\s+|mot con\s+)?((?:cho|meo)(?:\s+(?:va|voi)\s+(?:cho|meo))?))\b/;
const DATE = /(?<!(?:can|cai|tin|so)\s)\b(?:(?:thu\s*(?:[2-7]|hai|ba|tu|nam|sau|bay)|t[2-7]|chu nhat|cn)(?:\s+(?:nay|tuan sau|tuan toi))?|(?:next\s+)?(?:mon|tues|wednes|thurs|fri|satur|sun)day|cuoi tuan(?:\s+nay)?|hom nay|ngay mai|ngay kia|mai|\d{1,3} ngay nua|ngay \d{1,2}(?: thang \d{1,2})?|\d{1,2}-\d{1,2}-\d{4}|\d{1,2}\/\d{1,2}(?:\/\d{4})?)(?![a-z\d\/])/;
const CLOCK = /(?<![\w.,])\d{1,2}(?::\d{2}|\s*(?:h|g|gio)(?:\s*kem\s*\d{1,2}|\s*ruoi|\s*\d{2})?|\s*ruoi)(?:\s+(?:sang|trua|chieu|toi))?(?![a-z\d])/;
const PART_OF_DAY = /\b(?:buoi\s+)?(?:sang|trua|chieu)\b/g;
const REF = /\b(?:can|cai|tin)\s+(?:(?:thu|so)\s+(\d{1,2}|nhat|hai|ba|tu|nam)|(dau tien|dau))\b/g;
// Bare 'căn 2' (digits only), unless it is a size/price/count ('căn 2 phòng ngủ', 'căn 2pn'); checked on the accented text
// so 'cần 3 căn' (need 3 flats) is not read as 'căn 3'.
const REF_BARE = /\b(?:can|cai)\s+(\d{1,2})(?!\d|[.,]\d)(?!\s*(?:phong|pn|p\b|ngu|m2|m\b|tr\b|trieu|cu\b|can\b|nha\b|ho\b|tang|lau))/g;
const SEARCH_KEYS = new Set(['areas', 'budget_max_vnd', 'budget_min_vnd', 'bedrooms', 'size_min_m2', 'pet', 'landmark']);

export function ruleParse(text: string): NluOutput {
  const orig = canonicalText(text).slice(0, 600);
  const f = foldSameLength(orig);
  const cut = (s: Span) => orig.slice(s.start, s.end).trim().slice(0, 120);
  const patch: Patch[] = [];
  const add = (key: BriefKey, raw: string, mode: Patch['mode'] = 'explicit') => { if (raw && !patch.some((p) => p.key === key)) patch.push({ key, raw, mode }); };

  // Landmark phrases first ("tới/đến/gần/cách X"), so their areas are not taken as search areas.
  const places_raw: string[] = [];
  const landmarkSpans: Span[] = [];
  for (const m of orig.toLowerCase().matchAll(/(?:^|\s)(?:tới|đến|gần|cách|toi|den|gan|cach)\s+([^,.;!?]+)/g)) {
    const word = f.slice(m.index!, m.index! + m[0].length).trim().split(' ')[0];
    if (word === 'toi' && /[ốồổỗộ]/.test(orig.slice(m.index!, m.index! + 4).toLowerCase())) continue; // "tối" (evening / tối đa)
    if (word === 'toi' && /^(?:(?:da|thieu)\b|\d)/.test(foldSameLength(m[1]))) continue; // unaccented "toi da"
    if (word === 'toi' && /(?:tuan|thang|nam|sap)$/.test(f.slice(0, m.index!))) continue; // "tuần tới": next week
    const startRel = m[0].length - m[1].length;
    let phrase = orig.slice(m.index! + startRel, m.index! + m[0].length);
    const stop = foldSameLength(phrase).search(/\s(?:roi|va|de|bao xa|bao lau|nhe|nha|giup|cho minh)\b/);
    if (stop > 0) phrase = phrase.slice(0, stop);
    const then = phrase.normalize('NFC').toLowerCase().search(/\sthì(?=\s|$)/); // accented only: "Thị Nghè" is a place
    if (then > 0) phrase = phrase.slice(0, then);
    phrase = phrase.trim();
    if (!phrase || /^\d/.test(phrase) || /^(day|nhat|nhu)\b/.test(foldSameLength(phrase))) continue;
    const start = m.index! + startRel;
    landmarkSpans.push({ start: m.index!, end: start + phrase.length });
    if (places_raw.length < 5 && !places_raw.includes(phrase)) places_raw.push(phrase.slice(0, 60));
  }
  const inLandmark = (i: number) => landmarkSpans.some((s) => i >= s.start && i < s.end);

  // Areas: phrase after "ở/tại/khu (vực)"; else any area named outside landmark phrases ("ở gần X quận 11" is a landmark).
  let areas: string[] = [];
  const masked = [...orig].map((ch, i) => (inLandmark(i) ? ' ' : ch)).join('');
  for (const m of foldSameLength(masked).matchAll(/(?:^|\s)(?:o|tai|khu vuc|khu)\s+([^,.;!?]+)/g)) {
    const seg = masked.slice(m.index! + m[0].length - m[1].length, m.index! + m[0].length);
    for (const a of findAreasInText(seg)) if (!areas.includes(a)) areas.push(a);
  }
  if (!areas.length) areas = findAreasInText(masked);
  if (areas.length) add('areas', areas.join('|'));

  for (const m of f.matchAll(MONEY)) {
    const raw = cut({ start: m.index!, end: m.index! + m[0].length }).replace(/^(?:ngân sách|ngan sach|giá|gia)\s+/i, '');
    const p = parseMoney(raw);
    if (!p) continue;
    add(p.min !== undefined && p.max === undefined ? 'budget_min_vnd' : 'budget_max_vnd', raw);
    break;
  }
  const sizes = [...f.matchAll(SIZE)];
  const size = sizes.find((m) => m[1]) ?? sizes[0];
  if (size) { const s = size.index! + (size[1]?.length ?? 0); add('size_min_m2', cut({ start: s, end: s + size[2].length })); }
  const br = BEDROOMS.exec(f);
  if (br) add('bedrooms', cut({ start: br.index, end: br.index + br[0].length }));
  else { const h = householdRooms(f); if (h) add('bedrooms', cut(h), 'inferred'); } // a guess: stated as an assumption
  const pet = PET.exec(f);
  if (pet) {
    const g = pet[1] ?? pet[2];
    const s = g ? pet.index + pet[0].lastIndexOf(g) : pet.index;
    add('pet', cut({ start: s, end: g ? s + g.length : pet.index + pet[0].length }));
  }
  const dateM = DATE.exec(f) ?? /(?<![\p{L}\d])mốt(?![\p{L}\d])/iu.exec(orig);
  if (dateM) {
    const raw = cut({ start: dateM.index, end: dateM.index + dateM[0].length });
    if (resolveDateTime(raw, new Date(0))?.date || /cuoi tuan/.test(dateM[0])) add('viewing_date', raw);
  }
  const clock = CLOCK.exec(f);
  if (clock) add('viewing_time', cut({ start: clock.index, end: clock.index + clock[0].length }));
  else {
    // "đổi sang thứ 3" is not a morning; when an accented "sáng" exists, only that one counts.
    const morning = (m: RegExpMatchArray) => mentionsMorning(orig) && (!/sáng/i.test(orig) || /sáng/i.test(cut({ start: m.index!, end: m.index! + m[0].length })));
    const pod = [...f.matchAll(PART_OF_DAY)].find((m) => !/sang/.test(m[0]) || morning(m));
    const evening = /(?:buổi\s+)?tối(?!\s*(?:đa|thiểu))/i.exec(orig);
    if (pod) add('viewing_time', cut({ start: pod.index!, end: pod.index! + pod[0].length }));
    else if (evening) add('viewing_time', evening[0]);
  }

  const refs: NluOutput['refs'] = [];
  const accented = /[\u0300-\u036fđ]/.test(orig.toLowerCase().normalize('NFD'));
  for (const m of f.matchAll(REF)) {
    // "căn đầu" only with its accent ("cần đầu tư" folds to the same letters), unless the whole text is typed without accents.
    if (m[2] && accented && !/^(?:căn|cái|tin)/i.test(orig.slice(m.index!, m.index! + 3).normalize('NFC'))) continue;
    const n = m[2] ? 1 : /^\d+$/.test(m[1]) ? Number(m[1]) : m[1] === 'nhat' ? 1 : NUM_WORD[m[1]];
    if (n >= 1 && refs.length < 5) refs.push({ raw: cut({ start: m.index!, end: m.index! + m[0].length }), index: n - 1 });
  }
  for (const m of f.matchAll(REF_BARE)) {
    if (!/^(?:căn|cái)$/i.test(orig.slice(m.index!, m.index! + 3).normalize('NFC')) || refs.some((r) => r.index === Number(m[1]) - 1)) continue;
    if (Number(m[1]) >= 1 && refs.length < 5) refs.push({ raw: cut({ start: m.index!, end: m.index! + m[0].length }), index: Number(m[1]) - 1 });
  }
  refs.sort((a, b) => orig.indexOf(a.raw) - orig.indexOf(b.raw));

  const goals: string[] = [];
  if (patch.some((p) => SEARCH_KEYS.has(p.key)) || /\btim\b/.test(f)) goals.push('search');
  const rank = /\b(?:chon|top|loc ra|lay)\s+(\d{1,2}|hai|ba|bon|nam)\s*(?:can|cai)?\b/.exec(f);
  if (rank) goals.push(`rank:${/^\d+$/.test(rank[1]) ? Number(rank[1]) : NUM_WORD[rank[1]]}`);
  const distance = /quang duong|khoang cach|bao xa|di bao lau/.test(f);
  if (/so sanh/.test(f) && !distance) goals.push('compare');
  if (distance) goals.push('distance:landmark');
  const target = refs.length && !/tot nhat/.test(f) ? `ref:${refs[0].index! + 1}` : 'best';
  if (/dat lich|hen xem|xem nha|dat hen|\bbook\b/.test(f)) goals.push(`book:${target}`);
  if (/soan|nhan tin|tin nhan|nhan cho|nhan chu|viet tin/.test(f)) goals.push(`draft_message:${target}`);
  const fresh = /\b(?:co\s+)?(?:can|tin)\s+(?:nao\s+)?moi\b/.test(f) || asksForNew(orig);
  if (fresh && !goals.length) goals.push('new_listings');

  // "căn 2 có thang máy không?": a question about a listing on the list, not a pick and not a new search.
  const asksAbout = refs.length > 0 && !/\btim\b/.test(f) && !goals.some((g) => /^(?:book|draft_message|compare|distance)/.test(g))
    // "qua xem căn 1 thứ 7 được không" asks for a viewing, not about the listing
    && !patch.some((x) => x.key.startsWith('viewing_')) && !/\b(?:qua|di|den|toi)\s+(?:xem|coi)\b|\b(?:xem|coi)\s+nha\b/.test(f)
    && /\?\s*$|\b(?:co|con|duoc)\b.*\b(?:khong|ko|k|chua|hong)\b|\b(?:bao nhieu|may|the nao|ra sao)\b/.test(f);
  if (asksAbout) goals.length = 0;
  const first = goals[0]?.split(':')[0];
  const intent: NluOutput['intent'] = asksAbout ? 'ask_listing_info' : goals.includes('search') ? 'search'
    : first === 'book' ? 'book' : first === 'draft_message' ? 'draft_message' : first === 'new_listings' ? 'new_listings'
      : first === 'compare' ? 'compare' : refs.length ? 'select' : 'unknown';

  return { intent, goals: goals.slice(0, 10), patch: patch.slice(0, 12), refs, places_raw, vague: [] };
}
