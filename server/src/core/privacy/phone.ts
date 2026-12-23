import { createHmac } from 'node:crypto';
import type { Viewer } from '@gofind/shared/contracts';

export type PhoneMatch = { raw: string; normalized: string; start: number; end: number };

// Prefix (0 | 84 | +84 | (+84) | (84)) then the digits, each group separated by up to 3 spaces, dots or dashes
// ("090 - 123 - 4567"). Mobile: 10 digits in 0-form; landline: 02x + 8 digits (11). Not preceded or followed by
// another digit, so prices, coordinates and ids do not match.
const SEP = '[\\s.\\-]{0,3}';
const PREFIX = '(?:\\(\\+?84\\)\\s*|\\+?84' + SEP + '|\\(0|0)';
const MOBILE = new RegExp('(?<!\\d)' + PREFIX + '[35789](?:\\)?' + SEP + '\\d){8}(?!\\d)', 'g');
const LANDLINE = new RegExp('(?<!\\d)' + PREFIX + '2(?:\\)?' + SEP + '\\d){9}(?!\\d)', 'g');
const VN_PHONE = /^(?:0[35789]\d{8}|02\d{9})$/;

function normalize(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return digits.startsWith('84') && (digits.length === 11 || digits.length === 12) ? `0${digits.slice(2)}` : digits;
}

/** All Vietnamese phone numbers (mobile and landline) in `text`, in any common spelling, normalized to the 0-form. */
export function findPhones(text: string): PhoneMatch[] {
  const out: PhoneMatch[] = [];
  for (const re of [MOBILE, LANDLINE]) {
    for (const m of text.matchAll(re)) {
      const normalized = normalize(m[0]);
      const start = m.index!, end = start + m[0].length;
      if (!VN_PHONE.test(normalized) || out.some((p) => start < p.end && p.start < end)) continue;
      out.push({ raw: m[0], normalized, start, end });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Keep the first 3 and last 3 digits: 0901234567 → 090****567 */
export const maskPhone = (normalized: string) => `${normalized.slice(0, 3)}****${normalized.slice(-3)}`;

export function maskPhonesInText(text: string): string {
  let out = text;
  for (const p of findPhones(text).reverse()) out = out.slice(0, p.start) + maskPhone(p.normalized) + out.slice(p.end);
  return out;
}

/** Only the owner of this very listing may see its full phone numbers. */
export const canViewFullPhone = (viewer: Viewer, ownerId: string) =>
  viewer.role === 'owner' && !!viewer.owner_id && viewer.owner_id === ownerId;

/** Keyed hash used only internally to match duplicates; never shown, never sent to a model. */
export const phoneHash = (normalized: string, secret: string) =>
  createHmac('sha256', secret).update(normalized).digest('hex');
