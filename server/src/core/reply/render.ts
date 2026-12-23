import type { AssistantBlock, AssumptionItem, ConfirmationCard, ListingView } from '@gofind/shared/contracts';

export type RenderQuestion = { id: string; kind: string; key?: string; text: string; options: { label: string; value: string }[] };
export type TurnOutcome = {
  text?: string;
  assumptions: AssumptionItem[];
  listings?: ListingView[];
  comparison?: { text: string; table: { id: string; km?: number; price_vnd: number }[] };
  notices: { level: 'info' | 'warn'; text: string }[];
  cards: ConfirmationCard[];
  plan_id?: string;
  question?: RenderQuestion | null;
};

/** Deterministic reply layout (0 tokens). At most one question, always last. */
export function renderBlocks(r: TurnOutcome): AssistantBlock[] {
  const b: AssistantBlock[] = [];
  if (r.text) b.push({ type: 'text', text: r.text });
  if (r.assumptions.length) b.push({ type: 'assumptions', items: r.assumptions });
  if (r.listings?.length) b.push({ type: 'listings', items: r.listings });
  if (r.comparison) b.push({ type: 'comparison', text: r.comparison.text, table: r.comparison.table });
  for (const n of r.notices) b.push({ type: 'notice', level: n.level, text: n.text });
  for (const card of r.cards) b.push({ type: 'confirmation', card });
  if (r.plan_id) b.push({ type: 'plan', plan_id: r.plan_id });
  if (r.question) b.push({ type: 'question', id: r.question.id, text: r.question.text, options: r.question.options });
  return b;
}
