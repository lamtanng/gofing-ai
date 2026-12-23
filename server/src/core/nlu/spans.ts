/** Lower-case, diacritic-free copy with the SAME length as `s`, so regex indices on it map back to `s`. */
export function foldSameLength(s: string): string {
  return [...s].map((ch) => {
    const f = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
    return f.length === 1 ? f : ch.toLowerCase().slice(0, 1) || ' ';
  }).join('');
}

/** NFC, trimmed, single-spaced: the canonical "original" text spans are cut from. */
export const canonicalText = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ');
