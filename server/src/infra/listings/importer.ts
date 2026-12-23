import { ListingSchema, PlaceSchema, type Listing, type Place } from '@gofind/shared/contracts';
import type { ZodError } from 'zod';
import type { ListingService } from './listingService';

export type ImportError = { index: number; id?: string; message: string };
export type ImportResult = { listings: number; places: number; errors: ImportError[] };

const describe = (e: ZodError) => e.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
const idOf = (x: unknown) => (x && typeof x === 'object' && typeof (x as any).id === 'string' ? (x as any).id : undefined);

/**
 * Import a dataset `{ listings?, places? }` (or a bare array of listings). Each record is validated on its own:
 * bad ones are skipped and reported, good ones are stored. `replace` clears listings/places first and runs
 * `onReplace` so the caller can drop state that pointed at old listings (pending confirmations, seen ids, results).
 */
export function importDataset(svc: ListingService, json: unknown, mode: 'append' | 'replace', hooks: { onReplace: () => void }): ImportResult {
  const data = Array.isArray(json) ? { listings: json } : json;
  if (!data || typeof data !== 'object') {
    return { listings: 0, places: 0, errors: [{ index: -1, message: 'dataset must be an object { listings, places } or an array of listings' }] };
  }
  const rawListings = (data as any).listings ?? [];
  const rawPlaces = (data as any).places ?? [];
  const errors: ImportError[] = [];
  if (!Array.isArray(rawListings)) errors.push({ index: -1, message: 'listings must be an array' });
  if (!Array.isArray(rawPlaces)) errors.push({ index: -1, message: 'places must be an array' });
  if (errors.length) return { listings: 0, places: 0, errors };

  const listings: Listing[] = [];
  rawListings.forEach((x: unknown, index: number) => {
    const r = ListingSchema.safeParse(x);
    if (r.success) listings.push(r.data); else errors.push({ index, id: idOf(x), message: describe(r.error) });
  });
  const places: Place[] = [];
  rawPlaces.forEach((x: unknown, index: number) => {
    const r = PlaceSchema.safeParse(x);
    if (r.success) places.push(r.data); else errors.push({ index, id: idOf(x), message: `places: ${describe(r.error)}` });
  });

  if (mode === 'replace') {
    svc.clear();
    hooks.onReplace();
  }
  svc.upsertMany(listings);
  svc.upsertPlaces(places);
  return { listings: listings.length, places: places.length, errors };
}
