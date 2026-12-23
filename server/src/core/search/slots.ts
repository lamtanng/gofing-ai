import type { Listing } from '@gofind/shared/contracts';
import { vnParts } from '@gofind/shared/normalize/date';

/** Key of a booked slot, as held in the `booked` set: the slot string exactly as in `viewing_slots`. */
export const bookingKey = (listingId: string, slot: string) => `${listingId}|${slot}`;

/** Only an active listing can be viewed or written about. */
export const isForRent = (l: Listing) => l.status.trim().toLowerCase() === 'active';

const pad = (n: number) => String(n).padStart(2, '0');
function vnDate(t: number): string {
  const p = vnParts(new Date(t));
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

/**
 * Viewing slots that can still be booked: strictly after `now`, not booked, and on `date` (YYYY-MM-DD, +07:00 calendar)
 * when given. Chronological, without duplicates; unparseable slot strings are ignored.
 */
export function availableSlots(l: Listing, date: string | null, now: Date, booked: Set<string>): string[] {
  if (!isForRent(l)) return [];
  const seen = new Set<string>();
  const out: { slot: string; t: number }[] = [];
  for (const slot of l.viewing_slots) {
    const t = Date.parse(slot);
    if (!Number.isFinite(t) || seen.has(slot)) continue;
    seen.add(slot);
    if (t <= now.getTime() || booked.has(bookingKey(l.id, slot))) continue;
    if (date && vnDate(t) !== date) continue;
    out.push({ slot, t });
  }
  return out.sort((a, b) => a.t - b.t).map((x) => x.slot);
}

/** First of `dates` (e.g. [date, alt_date] from resolveDateTime) that still has slots; null when none has. */
export function slotsOnFirstDate(
  l: Listing, dates: (string | null | undefined)[], now: Date, booked: Set<string>,
): { date: string; slots: string[] } | null {
  for (const date of dates) {
    if (!date) continue;
    const slots = availableSlots(l, date, now, booked);
    if (slots.length) return { date, slots };
  }
  return null;
}
