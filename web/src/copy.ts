// Listing labels, worded exactly like server/src/core/reply/copy.ts (the web build cannot import server code).
export const COPY = {
  label_stale_price: 'Giá có thể đã thay đổi',
  label_maybe_dup: 'Có thể trùng với {id}',
  label_merged: 'Đã gộp {n} tin trùng',
  label_pet_unknown: 'Chưa rõ chính sách thú cưng — nên hỏi chủ nhà',
  distance: '≈ {km} km (ước tính)',
} as const;

export const fill = (template: string, vars: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

export const km = (n: number) => fill(COPY.distance, { km: String(n).replace('.', ',') });
