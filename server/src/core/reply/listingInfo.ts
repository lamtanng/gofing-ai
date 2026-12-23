import type { InfoTopic, ListingView, PetPolicy } from '@gofind/shared/contracts';
import { formatVnd } from '@gofind/shared/normalize/money';
import { fold } from '@gofind/shared/normalize/text';
import { extractFeatures } from '../search/features';
import { COPY, fill } from './copy';

const PET_TEXT: Record<PetPolicy, string> = {
  none: COPY.info_pet_none, cat_ok: COPY.info_pet_cat, dog_ok: COPY.info_pet_dog, all_ok: COPY.info_pet_all, unknown: COPY.info_pet_unknown,
};
/** Accented "chó" only: folded "cho" is also the very common "cho". */
const asksPet = (q: string) => /chó|mèo/i.test(q.normalize('NFC')) || /\b(meo|thu cung|pet)\b/.test(fold(q));

/** The words are part of an amenity the question asks about ("chợ" in "gần chợ không"): a fact of the listing, not a place to measure to. */
export const partOfAmenity = (question: string, words: string) => { const w = fold(words).trim(); return !!w && extractFeatures(question).some((feat) => fold(feat).split(' ').includes(w) || fold(feat) === w); };

/** The question names something the listing fields can answer: an amenity or pets, in its words or in the topic the model read. */
export const hasTopic = (q: string, topic?: InfoTopic) => extractFeatures(q).length > 0 || asksPet(q) || (!!topic && topic !== 'other');
const PET_ORDER: PetPolicy[] = ['all_ok', 'cat_ok', 'dog_ok', 'unknown', 'none'];

/**
 * The same question asked of several listings ("căn nào cho nuôi mèo?"): the listings grouped by what their fields say,
 * every id once, 0 tokens. null when there is one listing or the fields cannot answer it. `asked`: the listings are the
 * ones the message points at, not everything on screen.
 */
export function listAnswer(vs: ListingView[], question: string, asked = false, topic?: InfoTopic): string | null {
  const pets = asksPet(question) || topic === 'pet';
  if (vs.length < 2 || !(extractFeatures(question).length > 0 || pets)) return null;
  const ids = (keep: (v: ListingView) => boolean) => vs.filter(keep).map((v) => v.id).join(', ');
  const groups: string[] = [];
  for (const feat of extractFeatures(question)) {
    for (const [has, text] of [[true, COPY.info_feat_yes], [false, COPY.info_feat_no]] as const) {
      const list = ids((v) => v.feat.includes(feat) === has);
      if (list) groups.push(`${fill(text, { feat })}: ${list}`);
    }
  }
  if (pets) for (const p of PET_ORDER) { const list = ids((v) => v.pet_policy === p); if (list) groups.push(`${PET_TEXT[p]}: ${list}`); }
  return fill(COPY.info_list, { n: vs.length, which: asked ? COPY.info_list_asked : COPY.info_list_shown, groups: groups.join('; ') });
}

/**
 * Answer a question about one listing from its structured fields (0 tokens). Amenities and pets are answered directly;
 * anything else gets the known facts plus "not stated in the listing", never a guess. The text carries no phone and no
 * description: it is stored as-is, while listing cards are re-masked per role when history is shown.
 * `topic`: what the model read the question to be about; it answers where the words alone do not ("xin số", "cún ở được k").
 */
export function listingAnswer(v: ListingView, question: string, topic?: InfoTopic): string {
  const price = `${formatVnd(v.price_vnd)}/tháng${v.labels.stale_price ? ` (${COPY.info_price_stale})` : ''}`;
  const said = extractFeatures(question).map((feat) => fill(v.feat.includes(feat) ? COPY.info_feat_yes : COPY.info_feat_no, { feat }));
  if (asksPet(question) || topic === 'pet') said.push(PET_TEXT[v.pet_policy]);
  if (topic === 'price') said.push(fill(COPY.info_price, { price }));
  // The number itself is never put in a reply: the card shows it, masked or not, to whoever may see it.
  if (topic === 'contact') said.push(v.contact.phone_masked ? COPY.info_contact_masked : COPY.info_contact_shown);
  if (said.length) return `${v.id}: ${said.join('; ')}.`;
  const facts = [fill(COPY.value_bedrooms, { n: v.bedrooms }), fill(COPY.value_size, { n: v.size_m2 }), price, PET_TEXT[v.pet_policy], ...v.feat];
  // No field answers it outright: the question is named, so the facts read as what the listing does say about it.
  const q = question.replace(/\s+/g, ' ').trim();
  const about = q ? ` — ${fill(COPY.info_about, { q: q.length > 80 ? `${q.slice(0, 80)}…` : q })}` : '';
  return `${v.id}${about}: ${facts.join(', ')}. ${COPY.info_rest}`;
}
