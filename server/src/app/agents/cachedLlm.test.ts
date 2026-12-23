import { createCachedLlm } from './cachedLlm';
import { llmReturning } from './testkit';

const req = { agent: 'nlu', purpose: 'nlu', system: 'S', user: 'U', max_tokens: 200, json: true };

test('identical request → served from cache, onHit(agent) called, no call id', async () => {
  const inner = llmReturning(['{"a":1}']); const hits: string[] = [];
  const llm = createCachedLlm(inner, (a) => hits.push(a));
  const a = await llm.call(req); const b = await llm.call(req);
  expect(inner.reqs).toHaveLength(1); expect(hits).toEqual(['nlu']);
  expect(b).toMatchObject({ ok: true, text: '{"a":1}', cached: true, call_id: '' });
  expect(a).toMatchObject({ ok: true, call_id: 'C1' });
});
test('any difference in system/user/max_tokens/agent is a different key', async () => {
  const inner = llmReturning(['x']); const llm = createCachedLlm(inner, () => {});
  await llm.call(req); await llm.call({ ...req, user: 'U2' }); await llm.call({ ...req, max_tokens: 300 }); await llm.call({ ...req, agent: 'composer' });
  expect(inner.reqs).toHaveLength(4);
});
test('failures and retries are never cached; clear() empties the cache', async () => {
  let ok = false;
  const inner = { reqs: 0, async call() { this.reqs++; return ok ? { ok: true as const, text: 't', call_id: 'C', usage: { input: 1, output: 1, cached: 0 } } : { ok: false as const, error: 'e', call_id: 'E' }; } };
  const llm = createCachedLlm(inner, () => {});
  await llm.call(req); ok = true; await llm.call(req); expect(inner.reqs).toBe(2);
  await llm.call({ ...req, retry_of: 'C' }); await llm.call({ ...req, retry_of: 'C' }); expect(inner.reqs).toBe(4);
  llm.clear(); await llm.call(req); expect(inner.reqs).toBe(5);
});
test('a retry evicts the first attempt (its output was invalid), so the next turn calls the model again', async () => {
  const inner = llmReturning(['bad', 'good', 'good2']); const llm = createCachedLlm(inner, () => {});
  const a = await llm.call(req); await llm.call({ ...req, max_tokens: 300, retry_of: a.call_id });
  await llm.call(req);
  expect(inner.reqs).toHaveLength(3);
});
