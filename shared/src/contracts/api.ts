import type { ListingView } from './listing';
import type { ConfirmationCard } from './confirm';

export type ChatRequest = { text?: string; quick_reply?: { question_id: string; value: string } };

export type QuestionOption = { label: string; value: string };

/** undo: this turn replaced a saved value; sent back as quick_reply { question_id: `undo:${key}`, value } to restore it. */
export type AssumptionItem = { key: string; text: string; undo?: QuestionOption };

export type AssistantBlock =
  | { type: 'text'; text: string }
  | { type: 'listings'; items: ListingView[] }
  | { type: 'comparison'; text: string; table: { id: string; km?: number; price_vnd: number }[] }
  | { type: 'assumptions'; items: AssumptionItem[] }
  | { type: 'question'; id: string; text: string; options: QuestionOption[] }
  | { type: 'confirmation'; card: ConfirmationCard }
  | { type: 'plan'; plan_id: string }
  | { type: 'notice'; level: 'info' | 'warn'; text: string };

/** A carried-out confirmation: blocks say in the chat what was done (already saved to the transcript). */
export type ExecuteResponse = { ok: true; result: unknown; blocks: AssistantBlock[] };

export type ChatResponse = {
  turn: number;
  task_id: string;
  blocks: AssistantBlock[];
  plan_id?: string;
  usage: { calls: number; input_tokens: number; output_tokens: number };
};
