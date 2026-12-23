/** Exactly the request/response of Task 13's `llm.call` (structural, so agents don't depend on infra). */
export type LlmRequest = {
  agent: string; purpose: string; subtask_id?: string; system: string; user: string; max_tokens: number; json: boolean; retry_of?: string;
};
export type LlmResponse =
  | { ok: true; text: string; call_id: string; usage: { input: number; output: number; cached: number }; cached?: boolean }
  | { ok: false; error: string; call_id: string };
export type LlmLike = { call(req: LlmRequest): Promise<LlmResponse> };
