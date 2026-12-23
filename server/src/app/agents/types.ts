/** Exactly the request/response of Task 13's `llm.call` (structural, so agents don't depend on infra). */
export type LlmRequest = {
  agent: string; purpose: string; subtask_id?: string; system: string; user: string; max_tokens: number; json: boolean; retry_of?: string;
};
export type LlmResponse =
  | { ok: true; text: string; call_id: string; call_ids?: string[]; usage: { input: number; output: number; cached: number }; cached?: boolean }
  | { ok: false; error: string; call_id: string; call_ids?: string[] };

/** Every logged attempt of one call (the JSON-mode fallback logs 2); none for a cache hit. */
export const idsOf = (r: LlmResponse): string[] => r.call_ids ?? (r.call_id ? [r.call_id] : []);
export type LlmLike = { call(req: LlmRequest): Promise<LlmResponse> };
