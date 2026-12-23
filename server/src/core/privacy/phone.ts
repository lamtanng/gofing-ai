import { createHmac } from 'node:crypto';
import type { Viewer } from '@gofind/shared/contracts';

export type PhoneMatch = { raw: string; normalized: string; start: number; end: number };

// Prefix (0 | 84 | +84 | (+84)) followed by 9 digits, each optionally preceded by a space, dot or dash.
// Not preceded or followed by another digit, so prices, coordinates and ids do not match.
const CANDIDATE = /(?<!\d)(?:\(\+?84\)\s?|\+84[\s.\-]?|84|0)\d(?:[\s.\-]?\d){8}(?!\d)/g;
const VN_MOBILE = /^0[35789]\d{8}$/;

function normalize(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return digits.startsWith('84') && digits.length === 11 ? `0${digits.slice(2)}` : digits;
}

/** All Vietnamese mobile numbers in `text`, in any common spelling, normalized to the 0xxxxxxxxx form. */
export function findPhones(text: string): PhoneMatch[] {
  const out: PhoneMatch[] = [];
  for (const m of text.matchAll(CANDIDATE)) {
    const normalized = normalize(m[0]);
    if (VN_MOBILE.test(normalized)) out.push({ raw: m[0], normalized, start: m.index!, end: m.index! + m[0].length });
  }
  return out;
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
