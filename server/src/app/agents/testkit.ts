import type { LlmLike, LlmRequest } from './types';

/** Test double: returns the given texts in order (repeating the last), records requests. */
export function llmReturning(texts: string[]) {
  const reqs: LlmRequest[] = [];
  let n = 0;
  const llm: LlmLike & { reqs: LlmRequest[]; lastUser: string } = {
    reqs,
    get lastUser() { return reqs.at(-1)?.user ?? ''; },
    async call(req) {
      reqs.push(req);
      const text = texts[Math.min(n, texts.length - 1)];
      n++;
      return { ok: true, text, call_id: `C${n}`, usage: { input: 10, output: 5, cached: 0 } };
    },
  };
  return llm;
}
export const llmSpy = (text: string) => llmReturning([text]);
export function llmFailing(error = 'timeout') {
  const reqs: LlmRequest[] = [];
  return { reqs, async call(req: LlmRequest) { reqs.push(req); return { ok: false as const, error, call_id: `E${reqs.length}` }; } };
}
