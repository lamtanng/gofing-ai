import { NluOutputSchema, type NluOutput } from '@gofind/shared/contracts';
import { ruleParse } from '../../core/nlu/ruleParse';
import { extractJson } from './extractJson';
import { MAX_TOKENS, NLU_SYSTEM, wrapData } from './prompts';
import { idsOf, type LlmLike } from './types';

const MAX_TEXT = 1000;
const MAX_RECENT = 3;

/**
 * Understand a free-form message with the model (raw spans only). Invalid JSON gets one retry
 * (max_tokens × 1.5, retry_of); still invalid, or a provider error → the rule parser. Text is already PII-scrubbed.
 */
export async function runNlu(
  llm: LlmLike, i: { text: string; briefSummary: string; recent: string[] },
): Promise<{ output: NluOutput; source: 'model' | 'rule'; call_ids: string[] }> {
  const text = i.text.slice(0, MAX_TEXT);
  const user = wrapData({ brief: i.briefSummary.slice(0, 300), recent: i.recent.slice(-MAX_RECENT).map((r) => r.slice(0, 120)), text });
  const call_ids: string[] = [];
  let retry_of: string | undefined;
  for (const max_tokens of [MAX_TOKENS.nlu, Math.ceil(MAX_TOKENS.nlu * 1.5)]) {
    const r = await llm.call({ agent: 'nlu', purpose: 'nlu', system: NLU_SYSTEM, user, max_tokens, json: true, retry_of });
    call_ids.push(...idsOf(r));
    if (!r.ok) break;
    const parsed = NluOutputSchema.safeParse(extractJson(r.text));
    if (parsed.success) return { output: parsed.data, source: 'model', call_ids };
    retry_of = r.call_id || undefined;
  }
  return { output: ruleParse(text), source: 'rule', call_ids };
}
