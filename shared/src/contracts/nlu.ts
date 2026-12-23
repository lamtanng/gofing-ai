import { z } from 'zod';
import { BriefKeySchema } from './brief';

export const INTENTS = [
  'search', 'refine', 'compare', 'select', 'book', 'draft_message', 'new_listings',
  'ask_listing_info', 'edit_brief', 'smalltalk', 'unknown',
] as const;

/** Model output for understanding a free-form message. Values are raw spans; code normalizes them. */
export const NluOutputSchema = z.object({
  intent: z.enum(INTENTS),
  /** 'type[:arg]': search | rank:N | distance:landmark | book:best|ref:N|id:Lxxx | draft_message:<target> | compare */
  goals: z.array(z.string().max(40)).max(10),
  patch: z.array(z.object({ key: BriefKeySchema, raw: z.string().max(120), mode: z.enum(['explicit', 'inferred']) })).max(12),
  refs: z.array(z.object({ raw: z.string().max(60), index: z.number().int().nonnegative().optional() })).max(5),
  places_raw: z.array(z.string().max(60)).max(5),
  vague: z.array(z.object({ key: z.string().max(40), raw: z.string().max(60) })).max(5),
});
export type NluOutput = z.infer<typeof NluOutputSchema>;

/** Compact listing card sent to the composer: no title, description or phone (injection & PII safe). */
export type ComposerCard = {
  id: string; area: string; price_tr: number; br: number; m2: number;
  km?: number; stale: boolean; pet: string; feat: string[];
};
/** slot: false when no booking is prepared — the message then must NOT contain {{slot}} (default: required). */
export type ComposerInput = { top: ComposerCard[]; best: string; owner_name: string; ask: string[]; slot?: boolean };

export const ComposerOutputSchema = z.object({
  compare: z.string().max(600),
  /** contains the literal placeholder {{slot}} unless input.slot === false — enforced by the composer validator, not here */
  message: z.string().max(400),
});
export type ComposerOutput = z.infer<typeof ComposerOutputSchema>;
