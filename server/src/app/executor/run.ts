import type { Plan, Subtask, SubtaskStatus } from '@gofind/shared/contracts';
import type { Pressure, RunBudget } from './budget';

/** Structural subset of Task 11's Question. */
export type ReplanQuestion = { id: string; text: string; options: { label: string; value: string }[] };
export type Replan = { trigger: string; question?: ReplanQuestion };
export type StepCtx = { results: Record<string, unknown>; pressure: Pressure };
export type StepResult = { output: unknown; tokens?: number; status?: SubtaskStatus; replan?: Replan };
export type RunStatus = 'done' | 'waiting_confirmation' | 'needs_input' | 'failed';

/** Layers by depends_on (Kahn). Throws on cycles or unknown dependencies. */
export function layersOf(subtasks: Subtask[]): Subtask[][] {
  const ids = new Set(subtasks.map((s) => s.id));
  for (const s of subtasks) for (const d of s.depends_on) if (!ids.has(d)) throw new Error(`unknown dependency ${d} of ${s.id}`);
  const done = new Set<string>();
  const layers: Subtask[][] = [];
  let rest = subtasks;
  while (rest.length) {
    const layer = rest.filter((s) => s.depends_on.every((d) => done.has(d)));
    if (!layer.length) throw new Error(`plan has a cycle among ${rest.map((s) => s.id).join(', ')}`);
    layers.push(layer);
    for (const s of layer) done.add(s.id);
    rest = rest.filter((s) => !done.has(s.id));
  }
  return layers;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  if (!ms || ms <= 0) return p;
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Error(`timeout after ${ms}ms`)), ms); })])
    .finally(() => clearTimeout(t));
}

/**
 * Run a plan layer by layer (each layer in parallel). A step's `replan` or failure skips everything that
 * depends on it, transitively; independent branches keep running. Confirmation nodes only create cards
 * (the gate executes later), so their dependents still run.
 */
export async function runPlan(
  plan: Plan,
  handlers: Record<string, (ctx: StepCtx) => Promise<StepResult>>,
  opts: { budget: RunBudget; onUpdate: (s: Subtask) => void },
): Promise<{ status: RunStatus; results: Record<string, unknown>; replan?: Replan }> {
  const layers = layersOf(plan.subtasks);
  const results: Record<string, unknown> = {};
  const status = new Map<string, SubtaskStatus>();
  const blocked = new Set<string>();
  let replan: Replan | undefined;
  let failed = false;

  const emit = (s: Subtask, st: SubtaskStatus, tokens_used?: number) => {
    status.set(s.id, st);
    opts.onUpdate({ ...s, status: st, ...(tokens_used !== undefined && { tokens_used }) });
  };

  async function runOne(s: Subtask) {
    if (s.depends_on.some((d) => blocked.has(d))) { blocked.add(s.id); emit(s, 'skipped'); return; }
    const h = handlers[s.id];
    emit(s, 'running');
    if (!h) { failed = true; blocked.add(s.id); emit(s, 'failed'); return; }
    let tokens = 0;
    for (let attempt = 0; attempt <= s.on_failure.max_retries; attempt++) {
      try {
        const r = await withTimeout(Promise.resolve(h({ results, pressure: opts.budget.pressure() })), s.budget.timeout_ms);
        tokens += r.tokens ?? 0;
        opts.budget.add(r.tokens ?? 0);
        results[s.id] = r.output;
        const final: SubtaskStatus = r.status ?? (s.needs_confirmation ? 'waiting_confirmation' : 'done');
        emit(s, final, tokens);
        if (r.replan) { replan ??= r.replan; blocked.add(s.id); }
        if (final === 'failed') { failed = true; blocked.add(s.id); }
        return;
      } catch {
        // retry, then fail below
      }
    }
    failed = true; blocked.add(s.id); emit(s, 'failed', tokens);
  }

  for (const layer of layers) await Promise.all(layer.map(runOne));

  const final: RunStatus = failed ? 'failed' : replan ? 'needs_input'
    : [...status.values()].includes('waiting_confirmation') ? 'waiting_confirmation' : 'done';
  return { status: final, results, ...(replan && { replan }) };
}
