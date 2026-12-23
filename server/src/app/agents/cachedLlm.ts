import { createHash } from 'node:crypto';
import type { LlmLike, LlmRequest, LlmResponse } from './types';

/**
 * In-RAM prompt cache in front of llm.call. Key = sha256(agent + system + user + max_tokens): the prompt already
 * contains the brief summary and card data, so any change there changes the key. Only successful first attempts
 * are cached. A hit returns call_id '' (no model call happened) and reports onHit(agent) for telemetry.
 * A retry evicts the attempt it retries (that output failed validation). Call clear() on import, reset and model change.
 */
export function createCachedLlm(llm: LlmLike, onHit: (agent: string) => void) {
  const cache = new Map<string, Extract<LlmResponse, { ok: true }>>();
  const keyByCallId = new Map<string, string>();
  const keyOf = (r: LlmRequest) => createHash('sha256').update(JSON.stringify([r.agent, r.system, r.user, r.max_tokens])).digest('hex');
  return {
    async call(req: LlmRequest): Promise<LlmResponse> {
      const key = keyOf(req);
      if (req.retry_of) { const k = keyByCallId.get(req.retry_of); if (k) cache.delete(k); }
      const hit = req.retry_of ? undefined : cache.get(key);
      if (hit) { onHit(req.agent); return { ...hit, call_id: '', call_ids: [], cached: true, usage: { input: 0, output: 0, cached: 0 } }; }
      const res = await llm.call(req);
      if (res.ok && !req.retry_of) { cache.set(key, res); keyByCallId.set(res.call_id, key); }
      return res;
    },
    clear() { cache.clear(); keyByCallId.clear(); },
  };
}
export type CachedLlm = ReturnType<typeof createCachedLlm>;
