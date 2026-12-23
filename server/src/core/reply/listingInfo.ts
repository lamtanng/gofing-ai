import type { ListingView, PetPolicy } from '@gofind/shared/contracts';
import { formatVnd } from '@gofind/shared/normalize/money';
import { fold } from '@gofind/shared/normalize/text';
import { extractFeatures } from '../search/features';
import { COPY, fill } from './copy';

const PET_TEXT: Record<PetPolicy, string> = {
  none: COPY.info_pet_none, cat_ok: COPY.info_pet_cat, dog_ok: COPY.info_pet_dog, all_ok: COPY.info_pet_all, unknown: COPY.info_pet_unknown,
};
/** Accented "chó" only: folded "cho" is also the very common "cho". */
const asksPet = (q: string) => /chó|mèo/i.test(q.normalize('NFC')) || /\b(meo|thu cung|pet)\b/.test(fold(q));

/**
 * Answer a question about one listing from its structured fields (0 tokens). Amenities and pets are answered directly;
 * anything else gets the known facts plus "not stated in the listing", never a guess. The text carries no phone and no
 * description: it is stored as-is, while listing cards are re-masked per role when history is shown.
 */
export function listingAnswer(v: ListingView, question: string): string {
  const said = extractFeatures(question).map((feat) => fill(v.feat.includes(feat) ? COPY.info_feat_yes : COPY.info_feat_no, { feat }));
  if (asksPet(question)) said.push(PET_TEXT[v.pet_policy]);
  if (said.length) return `${v.id}: ${said.join('; ')}.`;
  const price = `${formatVnd(v.price_vnd)}/tháng${v.labels.stale_price ? ` (${COPY.info_price_stale})` : ''}`;
  const facts = [fill(COPY.value_bedrooms, { n: v.bedrooms }), fill(COPY.value_size, { n: v.size_m2 }), price, PET_TEXT[v.pet_policy], ...v.feat];
  return `${v.id}: ${facts.join(', ')}. ${COPY.info_rest}`;
}
