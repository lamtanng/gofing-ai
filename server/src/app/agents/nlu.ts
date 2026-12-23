import { NluOutputSchema, type NluOutput } from '@gofind/shared/contracts';
import { ruleParse } from '../../core/nlu/ruleParse';
import { scrubPii } from '../../core/privacy/pii';
import { extractJson } from './extractJson';
import { MAX_TOKENS, NLU_ANSWER_RULE, NLU_STATE_RULE, NLU_SYSTEM, wrapData } from './prompts';
import { idsOf, type LlmLike } from './types';

const MAX_TEXT = 1000;
const MAX_RECENT = 3;
const MAX_OPTIONS = 8;
/** Question and option texts can carry listing data (area names): no phones, no markup, cut short. */
const clean = (s: string, max: number) => scrubPii(s).text.replace(/[<>]/g, '').slice(0, max);

/** The question the assistant just asked, with its option labels in the order shown. */
export type PendingChoice = { question: string; options: string[] };

/**
 * What the user is looking at, so the model can tell "these listings" from a new search. Built by code from the session:
 * list = how many listings are shown, focus = position (from 1) of the one that is open, card = the viewing awaiting
 * confirmation, booked = the viewing already confirmed (so "is it done?" has something to refer to), owners = who owns
 * each listing shown, in the order shown (so "căn của a Phúc" can be given its position).
 */
export type ScreenState = { list: number; focus?: number; card?: string; booked?: string; owners?: string[] };
const MAX_OWNERS = 10;
/** An owner's name as the model gets it: letters only (never a digit, so never a phone), no note in brackets, cut short. */
const ownerName = (s: string) => s.replace(/\(.*?\)/g, ' ').replace(/[^\p{L}\s.-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30);

/**
 * Understand a free-form message with the model (raw spans only). Invalid JSON gets one retry
 * (max_tokens × 1.5, retry_of); still invalid, or a provider error → the rule parser. Text is already PII-scrubbed.
 */
export async function runNlu(
  llm: LlmLike, i: { text: string; briefSummary: string; recent: string[]; pending?: PendingChoice; state?: ScreenState },
): Promise<{ output: NluOutput; source: 'model' | 'rule'; call_ids: string[]; /** the provider could not be reached */ failed?: boolean }> {
  const text = i.text.slice(0, MAX_TEXT);
  const p = i.pending?.options.length ? i.pending : undefined;
  const st = i.state && (i.state.list > 0 || i.state.card || i.state.booked) ? i.state : undefined;
  const state = st && {
    list: st.list,
    ...(Number.isInteger(st.focus) && st.focus! >= 1 && st.focus! <= st.list && { focus: st.focus }),
    ...(st.card && { card: clean(st.card, 40).trim() }),
    ...(st.booked && { booked: clean(st.booked, 40).trim() }),
    ...(st.list > 0 && st.owners?.length && { owners: st.owners.slice(0, Math.min(st.list, MAX_OWNERS)).map(ownerName) }),
  };
  const user = wrapData({
    brief: i.briefSummary.slice(0, 300), recent: i.recent.slice(-MAX_RECENT).map((r) => r.slice(0, 120)),
    ...(state && { state }),
    ...(p && { ...(p.question && { question: clean(p.question, 160) }), options: p.options.slice(0, MAX_OPTIONS).map((o, n) => `${n + 1}. ${clean(o, 40)}`) }),
    text,
  });
  const system = NLU_SYSTEM + (state ? NLU_STATE_RULE : '') + (p ? NLU_ANSWER_RULE : '');
  const call_ids: string[] = [];
  let retry_of: string | undefined;
  let failed = false;
  for (const max_tokens of [MAX_TOKENS.nlu, Math.ceil(MAX_TOKENS.nlu * 1.5)]) {
    const r = await llm.call({ agent: 'nlu', purpose: 'nlu', system, user, max_tokens, json: true, retry_of });
    call_ids.push(...idsOf(r));
    if (!r.ok) { failed = true; break; }
    const parsed = NluOutputSchema.safeParse(extractJson(r.text));
    if (parsed.success) return { output: parsed.data, source: 'model', call_ids };
    retry_of = r.call_id || undefined;
  }
  return { output: ruleParse(text), source: 'rule', call_ids, ...(failed && { failed }) };
}
