import type { Plan } from '@gofind/shared/contracts';

/** Every tool a plan may name. Commit actions (book_viewing, send_message) are deliberately absent: only the gate creates them. */
export const PLAN_TOOLS: readonly string[] = [
  'normalize.money', 'normalize.date', 'normalize.area', 'places.resolve', 'brief.apply',
  'listings.query', 'dedupe.run', 'staleness.tag', 'rank.score', 'geo.distance', 'slots.available',
  'rank.pickBestWithSlot', 'gate.createConfirmation',
];
const GATE_TOOL = 'gate.createConfirmation';
const AGENT = /^(code:[a-z_]+|model:(nlu|composer)|gate)$/;
const BUDGET_KEYS = ['input_tokens', 'output_tokens', 'model_calls', 'timeout_ms'] as const;

const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isCount = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/**
 * Structural and safety check for any plan (template-built or model-proposed): required fields, known agents and
 * whitelisted tools, acyclic DAG with known dependencies, inputs only from upstream nodes, gate ⇔ confirmation,
 * code nodes spend no tokens, total budget covers the subtasks. Never throws.
 */
export function validatePlan(p: Plan): { ok: true } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!isObj(p)) return { ok: false, errors: ['plan is not an object'] };
  if (!isStr(p.plan_id)) errors.push('plan_id missing');
  if (!isStr(p.task_id)) errors.push('task_id missing');
  if (!Array.isArray(p.subtasks) || p.subtasks.length === 0) return { ok: false, errors: [...errors, 'subtasks missing or empty'] };

  const ids = new Set<string>();
  const deps = new Map<string, string[]>();
  p.subtasks.forEach((s, i) => {
    if (!isObj(s) || !isStr(s.id)) { errors.push(`subtask #${i}: id missing`); return; }
    if (ids.has(s.id)) errors.push(`${s.id}: duplicate id`);
    ids.add(s.id);
    deps.set(s.id, isStrArr(s.depends_on) ? s.depends_on : []);
  });

  for (const s of p.subtasks) {
    if (!isObj(s) || !isStr(s.id)) continue;
    const at = s.id;
    if (!isStr(s.goal)) errors.push(`${at}: goal missing`);
    if (typeof s.agent !== 'string' || !AGENT.test(s.agent)) errors.push(`${at}: unknown agent ${String(s.agent)}`);
    if (!isStrArr(s.allowed_tools)) errors.push(`${at}: allowed_tools must be a string array`);
    else {
      for (const t of s.allowed_tools) if (!PLAN_TOOLS.includes(t)) errors.push(`${at}: tool not allowed: ${t}`);
      if (String(s.agent).startsWith('model:') && s.allowed_tools.length) errors.push(`${at}: model agents may not use tools`);
      if (s.agent !== 'gate' && s.allowed_tools.includes(GATE_TOOL)) errors.push(`${at}: only gate nodes may use ${GATE_TOOL}`);
    }
    if (!Array.isArray(s.inputs) || !s.inputs.every((x) => isObj(x) && typeof x.from === 'string' && isStrArr(x.fields)))
      errors.push(`${at}: inputs malformed`);
    if (!isObj(s.output_schema)) errors.push(`${at}: output_schema missing`);
    if (!isStrArr(s.depends_on)) errors.push(`${at}: depends_on must be a string array`);
    else for (const d of s.depends_on) {
      if (d === at) errors.push(`${at}: depends on itself`);
      else if (!ids.has(d)) errors.push(`${at}: unknown dependency ${d}`);
    }
    if (!isObj(s.done_when) || !isStr(s.done_when.check) || !isObj(s.done_when.args)) errors.push(`${at}: done_when malformed`);
    if (!isObj(s.budget) || !BUDGET_KEYS.every((k) => isCount(s.budget[k]))) errors.push(`${at}: budget malformed`);
    else if (!String(s.agent).startsWith('model:') && (s.budget.input_tokens || s.budget.output_tokens || s.budget.model_calls))
      errors.push(`${at}: non-model node must have a zero token budget`);
    if (typeof s.needs_confirmation !== 'boolean') errors.push(`${at}: needs_confirmation missing`);
    else if (s.needs_confirmation !== (s.agent === 'gate')) errors.push(`${at}: needs_confirmation must be true exactly for gate nodes`);
    if (!isObj(s.on_failure) || !isCount(s.on_failure.max_retries) || typeof s.on_failure.fallback !== 'string' || !isStrArr(s.on_failure.replan_if))
      errors.push(`${at}: on_failure malformed`);
  }

  const order = topoOrder(ids, deps);
  if (!order) errors.push('dependency cycle detected');
  else {
    const anc = ancestors(order, deps);
    for (const s of p.subtasks) {
      if (!isObj(s) || !isStr(s.id) || !Array.isArray(s.inputs)) continue;
      for (const inp of s.inputs) {
        const from = isObj(inp) ? String(inp.from) : '';
        if (from === 'brief' || from === 'turn') continue;
        const m = /^subtask:(.+)$/.exec(from);
        if (!m) errors.push(`${s.id}: input source not allowed: ${from}`);
        else if (!anc.get(s.id)?.has(m[1])) errors.push(`${s.id}: input ${from} is not an upstream subtask`);
      }
    }
    if (Array.isArray(p.sync_points)) for (const sp of p.sync_points) {
      if (!isObj(sp) || !ids.has(sp.node) || !isStrArr(sp.after) || !sp.after.every((a) => anc.get(sp.node)?.has(a)))
        errors.push(`sync_points: invalid entry ${JSON.stringify(sp)}`);
    }
  }
  if (!Array.isArray(p.parallel_groups) || !p.parallel_groups.every((g) => isStrArr(g) && g.every((id) => ids.has(id))))
    errors.push('parallel_groups reference unknown subtasks');
  if (!Array.isArray(p.sync_points)) errors.push('sync_points missing');

  const tb = p.total_budget;
  if (!isObj(tb) || !BUDGET_KEYS.every((k) => isCount(tb[k])) || !(tb.reserve_pct >= 0 && tb.reserve_pct <= 100))
    errors.push('total_budget malformed');
  else for (const k of BUDGET_KEYS) {
    const sum = p.subtasks.reduce((a, s) => a + (isObj(s) && isObj(s.budget) && isCount(s.budget[k]) ? s.budget[k] : 0), 0);
    if (tb[k] < sum) errors.push(`total_budget.${k} ${tb[k]} < subtask sum ${sum}`);
  }

  return errors.length ? { ok: false, errors } : { ok: true };
}

/** Kahn topological order; null when there is a cycle. Unknown dependencies are ignored here (reported separately). */
export function topoOrder(ids: Set<string>, deps: Map<string, string[]>): string[] | null {
  const indeg = new Map([...ids].map((id) => [id, 0]));
  for (const id of ids) for (const d of deps.get(id) ?? []) if (ids.has(d) && d !== id) indeg.set(id, indeg.get(id)! + 1);
  const queue = [...ids].filter((id) => indeg.get(id) === 0);
  const out: string[] = [];
  while (queue.length) {
    const n = queue.shift()!;
    out.push(n);
    for (const id of ids) if ((deps.get(id) ?? []).includes(n) && id !== n) {
      indeg.set(id, indeg.get(id)! - 1);
      if (indeg.get(id) === 0) queue.push(id);
    }
  }
  const selfLoop = [...ids].some((id) => (deps.get(id) ?? []).includes(id));
  return out.length === ids.size && !selfLoop ? out : null;
}

function ancestors(order: string[], deps: Map<string, string[]>): Map<string, Set<string>> {
  const anc = new Map<string, Set<string>>();
  for (const id of order) {
    const set = new Set<string>();
    for (const d of deps.get(id) ?? []) { set.add(d); for (const a of anc.get(d) ?? []) set.add(a); }
    anc.set(id, set);
  }
  return anc;
}
