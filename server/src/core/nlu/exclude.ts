import { findAreasInText } from '../geo/area';
import { canonicalText, foldSameLength } from './spans';

/** Where the list of ruled-out districts ends: another clause or wish begins. */
const END = /[.;!?]|,\s*(?:lay|chon|tim|muon|thich|uu tien|chi|con)\b|\s(?:nhung|ma|thi|lay|chon|uu tien|con lai)\b/;

/**
 * Districts the user rules out: "trừ Quận 7 với Thủ Đức", "không thích Gò Vấp". Accents tell "trừ" from "trụ sở" and
 * "né" from "nè", so the bare letters count only when the whole text is typed without accents.
 */
export function excludedAreas(text: string): string[] {
  const orig = canonicalText(text);
  const lower = orig.toLowerCase();
  const f = foldSameLength(orig);
  const accented = /[\u0300-\u036fđ]/.test(lower.normalize('NFD'));
  const ends: number[] = [];
  const cue = (re: RegExp, s: string) => { for (const m of s.matchAll(re)) ends.push(m.index! + m[0].length); };
  cue(/\bkhong\s+(?:thich|muon|lay|chon|o)\b/g, f);
  if (accented) cue(/(?<![\p{L}])(?:ngoại trừ|trừ|né|loại)(?![\p{L}])/gu, lower);
  else cue(/\b(?:ngoai tru|tru|loai)\b/g, f);
  const out: string[] = [];
  for (const start of ends) {
    const stop = f.slice(start).search(END);
    for (const a of findAreasInText(orig.slice(start, stop < 0 ? undefined : start + stop))) if (!out.includes(a)) out.push(a);
  }
  return out;
}
