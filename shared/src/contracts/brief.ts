import { z } from 'zod';

export const BRIEF_KEYS = [
  'areas', 'budget_max_vnd', 'budget_min_vnd', 'bedrooms', 'pet', 'landmark', 'size_min_m2', 'viewing_date', 'viewing_time',
] as const;
export const BriefKeySchema = z.enum(BRIEF_KEYS);
export type BriefKey = z.infer<typeof BriefKeySchema>;

export type CriterionStatus = 'confirmed' | 'inferred' | 'missing' | 'stale';
export type PetWish = 'cat' | 'dog' | 'both' | 'none';

export type BriefCriterion = {
  key: BriefKey;
  value: unknown;
  status: CriterionStatus;
  /** user_message | quick_reply | brief_editor | inferred_from:<msg_id> | default */
  source: string;
  confirmed_at?: string;
  updated_at: string;
  raw?: string;
  /** alt: a second value the user is weighing ("10 hay 13 triệu") */
  pending_conflict?: { value: unknown; alt?: unknown; raw?: string; at: string };
};
export type Brief = Partial<Record<BriefKey, BriefCriterion>>;

/** A normalized change to the brief. Only code (normalizePatch) produces these — never the model directly. */
export type BriefPatchItem = {
  key: BriefKey; value: unknown; mode: 'explicit' | 'inferred'; source: string; raw?: string;
  /** The user said it, but this value is only a reading of it ("chục triệu", "10 hay 13 triệu"): ask before it replaces a confirmed one. */
  guess?: boolean;
  /** with guess: the other value the user is weighing */
  alt?: unknown;
};
