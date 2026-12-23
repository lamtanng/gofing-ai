import type { ExportLog } from '@gofind/shared/contracts';
import type { KeyStore } from '../llm/keyStore';
import type { PlansRepo } from '../repos/plans';
import type { Telemetry } from '../repos/telemetry';

/**
 * The assignment's log format, grouped by task_id. Built only from ids, counters and labels already stored
 * (llm_calls, turns, plans): no prompt, response, error text or credential can appear. provider_host is the host only.
 */
export function exportLog(d: { telemetry: Telemetry; plans: PlansRepo; keys: KeyStore }): ExportLog {
  const cfg = d.keys.get();
  const taskIds = [...new Set([...d.telemetry.taskIds(), ...d.plans.taskIds()])];
  return {
    run_id: d.telemetry.ctx().run_id,
    model: cfg?.model ?? 'mock',
    provider_host: cfg ? new URL(cfg.baseUrl).host : 'mock',
    tasks: taskIds.map((task_id) => {
      const calls = d.telemetry.calls(task_id);
      const plans = d.plans.byTask(task_id);
      const sum = (f: (c: (typeof calls)[number]) => number) => calls.reduce((a, c) => a + f(c), 0);
      const input = sum((c) => c.input_tokens);
      const output = sum((c) => c.output_tokens);
      return {
        task_id,
        duration_ms: d.telemetry.durationMs(task_id),
        plan: (plans.at(-1) as unknown as Record<string, unknown>) ?? null,
        plans,
        subtasks: plans.flatMap((p) => p.subtasks.map((s) => ({
          plan_id: p.plan_id, id: s.id, agent: s.agent, status: s.status ?? 'pending', tokens_used: s.tokens_used ?? 0,
          token_budget: (s.budget?.input_tokens ?? 0) + (s.budget?.output_tokens ?? 0),
        }))),
        calls,
        totals: {
          calls: calls.length, input_tokens: input, cached_input_tokens: sum((c) => c.cached_input_tokens),
          output_tokens: output, total_tokens: input + output, cache_hits: d.telemetry.cacheHits(task_id),
        },
      };
    }),
  };
}
