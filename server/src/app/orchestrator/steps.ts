/**
 * Code steps that can be switched off (env DISABLED_STEPS, comma separated) to compare them with the model alone:
 * - shortcuts: short sentences read without the model ("căn thứ 2", "giá dưới 13tr", "có căn mới không")
 * - finance:   deposit / price-offer wording answered with the blocked notice
 * - reconcile: the model's reading checked against the message itself
 * For testing only; nothing is off by default. The confirmation gate is not here on purpose: it can never be turned off.
 */
export const STEPS = ['shortcuts', 'finance', 'reconcile'] as const;
export type Step = (typeof STEPS)[number];

export function parseDisabledSteps(raw: string | undefined): Set<Step> {
  const names = (raw ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const bad = names.filter((n) => !(STEPS as readonly string[]).includes(n));
  if (bad.length) throw new Error(`DISABLED_STEPS: unknown "${bad.join(', ')}". Valid: ${STEPS.join(', ')}`);
  return new Set(names as Step[]);
}
