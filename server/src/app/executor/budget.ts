import type { Plan } from '@gofind/shared/contracts';

export type Pressure = 'ok' | 'compact' | 'exhausted';

/** Token budget of one plan run: ≥80% used → compact composer, ≥100% → no more model calls (templates). */
export function createBudget(total: Plan['total_budget']) {
  const cap = total.input_tokens + total.output_tokens;
  let used = 0;
  return {
    add(tokens: number) { used += Math.max(0, tokens); },
    used: () => used,
    pressure(): Pressure {
      if (cap <= 0 || used >= cap) return 'exhausted';
      return used >= cap * 0.8 ? 'compact' : 'ok';
    },
  };
}
export type RunBudget = ReturnType<typeof createBudget>;
