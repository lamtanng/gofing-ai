/**
 * What each request depends on, in the order it is checked. The model only says what the user wants; whether it can be
 * done now is decided here, from facts the code knows. A request that is not listed (search, small talk, criteria,
 * "xong chưa") depends on nothing. Booking also needs a free day and hour (asked with the real slots), and confirming a
 * card checks its own conditions again at that moment (gate and executors): right user, booking before its message,
 * listing still for rent, slot still free and still ahead.
 */
export const NEEDS = {
  compare: ['list', 'two_listings'],
  distance: ['list'],
  ask_listing_info: ['list', 'listing'],
  book: ['list', 'listing', 'available', 'not_booked'],
  draft_message: ['list', 'listing', 'available'],
} as const;
export type Action = keyof typeof NEEDS;
export type Need = (typeof NEEDS)[Action][number];

/** A fact left out is not known yet and is not judged. */
export type Facts = {
  /** listings on screen */
  list: number;
  /** it is clear which listing is meant (named, numbered, in focus, or the only one) */
  listing?: boolean;
  /** that listing is still for rent */
  available?: boolean;
  /** the user already has a coming viewing of it and did not ask for another time */
  booked?: boolean;
};

/** The first condition that is not met, or null when the action can go on. */
export function firstUnmet(action: Action, f: Facts): Need | null {
  const met: Record<Need, boolean> = {
    list: f.list > 0 || (!!f.listing && action !== 'compare' && action !== 'distance'), // a listing named by its id needs no list
    two_listings: f.list >= 2,
    listing: f.listing !== false,
    available: f.available !== false,
    not_booked: !f.booked,
  };
  return NEEDS[action].find((n) => !met[n]) ?? null;
}
