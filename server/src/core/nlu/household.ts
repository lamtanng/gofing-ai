const NUM: Record<string, number> = { mot: 1, hai: 2, ba: 3, bon: 4, nam: 5, sau: 6 };
const n = (s: string | undefined, dflt: number) => (s ? (/^\d+$/.test(s) ? Number(s) : NUM[s] ?? dflt) : dflt);

const ADULTS = /(?<![a-z\d])(?:(\d{1,2}|mot|hai|ba|bon|nam|sau)\s*nguoi lon|(?:hai\s+)?vo chong)(?![a-z])/;
const KIDS = /(?<![a-z\d])(?:(\d{1,2}|mot|hai|ba|bon)\s*(?:em be|be nho|be|con nho|con|chau|dua tre|tre em|tre)|em be|be nho|con nho|tre nho)(?![a-z])/;

/**
 * "2 người lớn và 1 em bé" → 2 bedrooms: one room per couple of adults, one more when there are children.
 * `folded` is accent-folded, lower-case text of the same length as the original, so the span maps back.
 * Returns null when no adult count is said (children alone, or a bare "còn", say nothing about rooms).
 */
export function householdRooms(folded: string): { rooms: number; start: number; end: number } | null {
  const a = ADULTS.exec(folded);
  if (!a) return null;
  const adults = a[1] ? n(a[1], 2) : 2;
  const afterAdults = a.index + a[0].length;
  const k = KIDS.exec(folded.slice(afterAdults, afterAdults + 40));
  const kids = k ? n(k[1], 1) : 0;
  const rooms = Math.min(5, Math.max(1, Math.ceil(adults / 2)) + (kids > 0 ? 1 : 0));
  return { rooms, start: a.index, end: k ? afterAdults + k.index + k[0].length : afterAdults };
}
