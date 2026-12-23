import { fold } from '@gofind/shared/normalize/text';

export const FEATURES = ['ban công', 'thang máy', 'nội thất', 'máy giặt', 'chỗ để xe', 'bảo vệ', 'gần chợ'] as const;

// Folded (no diacritics) patterns, whole words only.
const PATTERNS: Record<(typeof FEATURES)[number], RegExp> = {
  'ban công': /\bban cong\b/,
  'thang máy': /\bthang may\b/,
  'nội thất': /\bnoi that\b/,
  'máy giặt': /\bmay giat\b/,
  'chỗ để xe': /\b(cho de xe|de xe|ham xe|bai xe|giu xe)\b/,
  'bảo vệ': /\bbao ve\b/,
  'gần chợ': /\bgan cho\b/,
};

// 'không có X', 'ko X', 'chưa có X', 'không X' → X is absent.
const NEGATION = /\b(khong|ko|k|chua)( co)? $/;

/** Fixed amenity list found in a description. Only these short tags ever reach the model, never the description. */
export function extractFeatures(description: string): string[] {
  const f = fold(description);
  return FEATURES.filter((k) => {
    const re = new RegExp(PATTERNS[k].source, 'g');
    for (const m of f.matchAll(re)) if (!NEGATION.test(f.slice(Math.max(0, m.index! - 12), m.index!))) return true;
    return false;
  });
}
