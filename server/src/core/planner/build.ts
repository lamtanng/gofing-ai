import { randomUUID } from 'node:crypto';
import type { Budget, Plan, Subtask } from '@gofind/shared/contracts';
import {
  BLOCK_ORDER, BLOCKS, DEFAULT_SHORTLIST_N, ON_BUDGET_PRESSURE, RESERVE_PCT, RISKS, type BlockKey, type BlockOpts, type ComposeParts,
} from './blocks';

const RESERVE = 1 + RESERVE_PCT / 100;
const MAX_SHORTLIST_N = 10;

/** A planned subtask; `call_ids` (extra field) links model calls already made for it, e.g. the nlu call of S1. */
export type PlannedSubtask = Subtask & { call_ids?: string[] };

type Goals = { list: string[]; types: Set<string>; n: number | null; bookTarget: string; draftTarget: string };

/** Keep known goals, first of each type wins. Formats (spec §17.1): search | rank[:N] | distance[:landmark] | compare | book[:target] | draft_message[:target]. */
function parseGoals(goals: string[]): Goals {
  const out: Goals = { list: [], types: new Set(), n: null, bookTarget: 'best', draftTarget: 'best' };
  for (const raw of goals ?? []) {
    const g = String(raw ?? '').trim();
    const i = g.indexOf(':');
    const type = i < 0 ? g : g.slice(0, i);
    const arg = i < 0 ? '' : g.slice(i + 1).trim();
    if (!['search', 'rank', 'distance', 'compare', 'book', 'draft_message'].includes(type) || out.types.has(type)) continue;
    out.types.add(type);
    out.list.push(g);
    if (type === 'rank' && /^\d+$/.test(arg) && +arg >= 1) out.n = Math.min(+arg, MAX_SHORTLIST_N);
    if (type === 'book' && arg) out.bookTarget = arg;
    if (type === 'draft_message' && arg) out.draftTarget = arg;
  }
  return out;
}

function selectBlocks(g: Goals): Set<BlockKey> {
  const t = g.types;
  const has = new Set<BlockKey>(['nlu', 'brief_update']);
  const downstream = t.has('distance') || t.has('compare') || t.has('book') || t.has('draft_message');
  if (t.has('search') || t.has('rank')) has.add('search');
  if (t.has('rank') || (has.has('search') && downstream)) has.add('rank');
  if (t.has('distance')) has.add('distance');
  if (t.has('book')) { has.add('slots'); has.add('decide'); has.add('gate_book'); }
  if (t.has('draft_message') || t.has('compare')) has.add('compose');
  if (t.has('draft_message')) has.add('gate_message');
  return has;
}

function composeParts(g: Goals, has: Set<BlockKey>): ComposeParts {
  if (!g.types.has('draft_message')) return ['compare'];
  return g.types.has('compare') || has.has('rank') ? ['compare', 'message'] : ['message'];
}

function intentOf(g: Goals): string {
  const parts = [
    g.types.has('search') || g.types.has('rank') ? 'search' : '',
    g.types.has('distance') || g.types.has('compare') ? 'compare' : '',
    g.types.has('book') ? 'book' : '',
    g.types.has('draft_message') ? 'draft' : '',
  ].filter(Boolean);
  return parts.join('_');
}

/** Depth-based layers of the DAG; layers with ≥2 nodes can run in parallel. */
function layers(subtasks: Subtask[]): string[][] {
  const depth = new Map<string, number>();
  for (const s of subtasks) depth.set(s.id, s.depends_on.reduce((d, x) => Math.max(d, (depth.get(x) ?? 0) + 1), 0));
  const byDepth = new Map<number, string[]>();
  for (const s of subtasks) byDepth.set(depth.get(s.id)!, [...(byDepth.get(depth.get(s.id)!) ?? []), s.id]);
  return [...byDepth.entries()].sort((a, b) => a[0] - b[0]).map(([, ids]) => ids);
}

/**
 * Compose the template DAG for ≥2 known goals (null otherwise). Pure apart from the plan id (injectable).
 * Blocks keep the canonical order of spec §8.4 and are renumbered S1… in that order.
 */
export function buildPlan(i: {
  task_id: string; goals: string[]; nluCall?: { call_id: string; tokens: number }; newId?: () => string;
}): Plan | null {
  const g = parseGoals(i.goals);
  if (g.list.length < 2) return null;
  const has = selectBlocks(g);
  const n = g.n ?? DEFAULT_SHORTLIST_N;
  const opts: BlockOpts = { n, bookTarget: g.bookTarget, draftTarget: g.draftTarget, parts: composeParts(g, has) };
  const keys = BLOCK_ORDER.filter((k) => has.has(k));
  const idOf = new Map(keys.map((k, idx) => [k, `S${idx + 1}`]));
  const id = (k: BlockKey) => idOf.get(k)!;

  const subtasks: PlannedSubtask[] = keys.map((k) => {
    const spec = BLOCKS[k](opts);
    const depends_on = [...new Set(spec.depends.map((alts) => alts.find((a) => has.has(a))).filter((a): a is BlockKey => !!a).map(id))];
    const inputs = spec.inputs
      .map((alts) => alts.find((a) => a.from === 'brief' || a.from === 'turn' || has.has(a.from)))
      .filter((a): a is NonNullable<typeof a> => !!a)
      .map((a) => ({ from: a.from === 'brief' || a.from === 'turn' ? a.from : `subtask:${id(a.from)}`, fields: a.fields }));
    const { depends: _d, inputs: _i, ...rest } = spec;
    return { id: id(k), ...rest, inputs, depends_on, status: 'pending', tokens_used: 0 };
  });

  if (i.nluCall) Object.assign(subtasks[0], { status: 'done', tokens_used: i.nluCall.tokens, call_ids: [i.nluCall.call_id] });

  const sum = (k: keyof Budget) => subtasks.reduce((a, s) => a + s.budget[k], 0);
  const replan_triggers = [
    ...(has.has('search') ? [`${id('search')}.count == 0`] : []),
    ...(has.has('rank') ? [`${id('search')}.count < ${n}`] : []),
    ...(has.has('slots') ? [`${id('slots')}.slots_on_date == 0`] : []),
    'brief_changed_during_plan',
    `${id('nlu')}.failed_after_retry`,
  ];

  return {
    plan_id: `PL-${(i.newId ?? randomUUID)()}`,
    task_id: i.task_id,
    intent: intentOf(g),
    goals: g.list,
    total_budget: {
      input_tokens: Math.round(sum('input_tokens') * RESERVE),
      output_tokens: Math.round(sum('output_tokens') * RESERVE),
      model_calls: sum('model_calls'),
      timeout_ms: Math.round(sum('timeout_ms') * RESERVE),
      reserve_pct: RESERVE_PCT,
    },
    on_budget_pressure: { ...ON_BUDGET_PRESSURE },
    parallel_groups: layers(subtasks).filter((l) => l.length >= 2),
    sync_points: subtasks.filter((s) => s.depends_on.length >= 2).map((s) => ({ after: [...s.depends_on], node: s.id })),
    risks: RISKS.filter((r) => has.has(r.when)).map((r) => r.text),
    replan_triggers,
    subtasks,
  };
}
