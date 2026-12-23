import { z } from 'zod';
import { BriefKeySchema } from './brief';

export const INTENTS = [
  'search', 'refine', 'compare', 'select', 'book', 'draft_message', 'new_listings',
  'ask_listing_info', 'ask_distance', 'ask_slots', 'ask_status', 'cancel', 'edit_brief', 'smalltalk', 'unknown',
] as const;

/**
 * The model's own reading of a span: district names (areas) or cat|dog|both|none (pet). Only a proposal — code checks it.
 * A malformed value is dropped instead of rejecting (and re-asking for) the whole output.
 */
const PatchValueSchema = z.union([z.array(z.string().max(40)).max(10), z.enum(['cat', 'dog', 'both', 'none'])]).optional().catch(undefined);

/**
 * How a message points at a listing: the one in view ("căn này"), its place in the list ("căn 2"), its owner ("căn của a
 * Phúc"), every listing shown ("căn nào…?") or a description ("căn 7,5 triệu"). The model labels the way; code finds the listing.
 */
export const REF_WAYS = ['current', 'order', 'owner', 'all', 'other'] as const;

/**
 * What a question about a listing asks for: reaching the owner (the phone number), the rent, pets, anything else (an
 * amenity is read from the words of the question by code, which knows the ones a listing can have). The model labels the topic; code answers it from the listing's fields. A wrong label gives a true answer to
 * another question, never a wrong fact.
 */
export const INFO_TOPICS = ['contact', 'price', 'pet', 'other'] as const;
export type InfoTopic = (typeof INFO_TOPICS)[number];

/**
 * Model output for understanding a free-form message. `raw` is the user's own words; code normalizes it.
 * Lists the model leaves out are empty: asking again would cost a whole second call for nothing. Only `intent` is required.
 */
export const NluOutputSchema = z.object({
  intent: z.enum(INTENTS),
  /** 'type[:arg]': search | rank:N | distance:landmark | book:best|ref:N|id:Lxxx | draft_message:<target> | compare | list (a question asked of every listing shown) */
  goals: z.array(z.string().max(40)).max(10).default([]),
  patch: z.array(z.object({ key: BriefKeySchema, raw: z.string().max(120), value: PatchValueSchema,
    /** The same amount, day or hour said in digits ("ba bữa nữa" → "3 ngày nữa"), when the words are hard to read. Code computes the value from it. */
    plain: z.string().max(60).optional().catch(undefined), mode: z.enum(['explicit', 'inferred']).catch('explicit') })).max(12).default([]),
  /** `index` (from 0) belongs to "order" only; `owner` is the name the model read for "owner". Neither is trusted as given: code looks the listing up. */
  refs: z.array(z.object({ raw: z.string().max(60), by: z.enum(REF_WAYS).optional().catch(undefined), owner: z.string().max(40).optional().catch(undefined),
    index: z.number().int().nonnegative().optional().catch(undefined) })).max(5).default([]),
  places_raw: z.array(z.string().max(60)).max(5).default([]),
  vague: z.array(z.object({ key: z.string().max(40), raw: z.string().max(60) })).max(5).default([]),
  /** Districts the user does not want ("trừ Quận 7"). Only a proposal: code keeps the ones the message names. */
  exclude_areas: z.array(z.string().max(40)).max(10).optional().catch(undefined),
  /** 1-based number of the pending question's option the user chose. Only a proposal: code checks it is on the list. */
  answer: z.number().int().min(1).optional().catch(undefined),
  /** ask_listing_info only: the topic of the question. */
  topic: z.enum(INFO_TOPICS).optional().catch(undefined),
});
export type NluOutput = z.infer<typeof NluOutputSchema>;

/** Compact listing card sent to the composer: no title, description or phone (injection & PII safe). */
export type ComposerCard = {
  id: string; area: string; /** with its unit, e.g. "10,2 triệu" */ price: string; br: number; m2: number;
  km?: number; stale: boolean; pet: string; feat: string[];
};
/** slot: false when no booking is prepared — the message then must NOT contain {{slot}} (default: required). */
export type ComposerFacts = { cheapest?: string; largest?: string; nearest?: string };
/** facts: comparisons computed by code, so the model does not have to compare numbers itself. */
export type ComposerInput = { top: ComposerCard[]; best: string; owner_name: string; ask: string[]; slot?: boolean; facts?: ComposerFacts };

export const ComposerOutputSchema = z.object({
  compare: z.string().max(600),
  /** contains the literal placeholder {{slot}} unless input.slot === false — enforced by the composer validator, not here */
  message: z.string().max(400),
});
export type ComposerOutput = z.infer<typeof ComposerOutputSchema>;
