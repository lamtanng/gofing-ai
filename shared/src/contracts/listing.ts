import { z } from 'zod';

export const PetPolicySchema = z.enum(['none', 'cat_ok', 'dog_ok', 'all_ok', 'unknown']);
export type PetPolicy = z.infer<typeof PetPolicySchema>;

/** Listing exactly as in the assignment's data format (raw, internal only — never sent to browser or model). */
export const ListingSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  area: z.string(),
  address_hint: z.string().default(''),
  lat: z.number(),
  lng: z.number(),
  price_vnd: z.number().int().nonnegative(),
  price_updated_at: z.string().regex(/^\d{4}-\d{2}-\d{2}/),
  bedrooms: z.number().int().nonnegative(),
  size_m2: z.number().positive(),
  pet_policy: PetPolicySchema,
  description: z.string().default(''),
  contact: z.object({ owner_id: z.string().min(1), name: z.string(), phone: z.string() }),
  viewing_slots: z.array(z.string()).default([]),
  posted_at: z.string(),
  status: z.string(),
});
export type Listing = z.infer<typeof ListingSchema>;

export const PlaceSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  aliases: z.array(z.string()).default([]),
  lat: z.number(),
  lng: z.number(),
});
export type Place = z.infer<typeof PlaceSchema>;

export type Role = 'guest' | 'renter' | 'owner';
export type Viewer = { role: Role; user_id: string; owner_id?: string };

export type BudgetStatus = 'within' | 'unconfirmed' | 'over';

/** What leaves the server for a listing: phones masked per role, no phone hashes. */
export type ListingView = Omit<Listing, 'contact'> & {
  contact: { owner_id: string; name: string; phone: string; phone_masked: boolean };
  labels: {
    stale_price: boolean;
    budget_status: BudgetStatus;
    pet_unknown: boolean;
    merged: { count: number; merged_ids: string[]; price_range?: [number, number] } | null;
    maybe_dup_of: string[];
  };
  distance?: { km: number; minutes: number; place_id: string };
  feat: string[];
  score?: number;
};
