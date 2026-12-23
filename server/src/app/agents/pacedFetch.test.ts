import { pacedFetch } from '../../../../scripts/lib/pacedFetch';

/** A clock that only moves when the code sleeps, and a provider that answers from a list. */
function rig(answers: { status: number; body?: string }[]) {
  let t = 0; const slept: number[] = []; const starts: number[] = []; const signals: unknown[] = [];
  const inner = (async (_u: any, init: any) => {
    starts.push(t); signals.push(init?.signal);
    const a = answers[Math.min(starts.length - 1, answers.length - 1)];
    return new Response(a.body ?? '{}', { status: a.status });
  }) as typeof fetch;
  const sleep = async (ms: number) => { slept.push(ms); t += ms; };
  return { inner, sleep, now: () => t, slept, starts, signals };
}
const OK = { status: 200, body: '{"ok":true}' };
const QUOTA = { status: 503, body: '[gemini] [429]: {"error":{"code":429,"message":"You exceeded your current quota"}} (reset after 7s)' };

test('calls start at least gapMs apart; without a gap nothing waits', async () => {
  const r = rig([OK]);
  const f = pacedFetch(r.inner, { gapMs: 1000, sleep: r.sleep, now: r.now });
  await f('http://x'); await f('http://x'); await Promise.all([f('http://x'), f('http://x')]);
  expect(r.starts).toEqual([0, 1000, 2000, 3000]);
  const free = rig([OK]); const g = pacedFetch(free.inner, { sleep: free.sleep, now: free.now });
  await g('http://x'); await g('http://x');
  expect(free.slept).toEqual([]);
});
test('a call refused for rate is waited out and sent again; the answer that finally comes is returned', async () => {
  const r = rig([{ status: 429 }, { status: 429 }, OK]);
  const f = pacedFetch(r.inner, { waitMs: 5000, sleep: r.sleep, now: r.now });
  const res = await f('http://x');
  expect(res.status).toBe(200); expect(await res.text()).toBe('{"ok":true}');
  expect(r.slept).toEqual([5000, 10000]); expect(f.waits()).toBe(2);
});
test('a gateway error that carries the provider’s 429 counts as rate, and its "reset after" is respected', async () => {
  const r = rig([QUOTA, OK]);
  const f = pacedFetch(r.inner, { waitMs: 1000, sleep: r.sleep, now: r.now });
  expect((await f('http://x')).status).toBe(200);
  expect(r.slept).toEqual([7000]);
});
test('after the last retry the refusal itself is returned, still readable', async () => {
  const r = rig([QUOTA]);
  const f = pacedFetch(r.inner, { retries: 2, waitMs: 1000, sleep: r.sleep, now: r.now });
  const res = await f('http://x');
  expect(res.status).toBe(503); expect(await res.text()).toContain('quota'); expect(r.starts).toHaveLength(3);
});
test('other failures are not retried', async () => {
  for (const a of [{ status: 401, body: 'Missing API key' }, { status: 500, body: 'boom' }, { status: 503, body: 'upstream down' }]) {
    const r = rig([a]);
    expect((await pacedFetch(r.inner, { sleep: r.sleep, now: r.now })('http://x')).status).toBe(a.status);
    expect(r.starts).toHaveLength(1); expect(r.slept).toEqual([]);
  }
});
test('the caller’s deadline does not count the waiting: each attempt gets its own', async () => {
  const r = rig([{ status: 429 }, OK]);
  const mine = AbortSignal.timeout(60_000);
  await pacedFetch(r.inner, { sleep: r.sleep, now: r.now })('http://x', { signal: mine });
  expect(r.signals).toHaveLength(2);
  for (const s of r.signals) { expect(s).toBeInstanceOf(AbortSignal); expect(s).not.toBe(mine); }
});
test('once a call was refused through every retry, later calls are sent once: an exhausted daily quota does not stall the run', async () => {
  const r = rig([QUOTA, QUOTA, QUOTA, QUOTA, OK, QUOTA, OK]);
  const f = pacedFetch(r.inner, { retries: 2, waitMs: 1000, sleep: r.sleep, now: r.now });
  expect((await f('http://x')).status).toBe(503); // 3 attempts, 2 waits
  expect((await f('http://x')).status).toBe(503); // 1 attempt, no wait
  expect(r.starts).toHaveLength(4); expect(r.slept).toHaveLength(2);
  expect((await f('http://x')).status).toBe(200); // the provider answers again …
  expect((await f('http://x')).status).toBe(200); // … so a refusal is waited out again
  expect(r.starts).toHaveLength(7); expect(r.slept).toHaveLength(3);
});
test('an overloaded model is waited out like a rate refusal; any other server error is returned at once', async () => {
  const r = rig([{ status: 503, body: '[503]: {"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"} (reset after 16s)' }, OK]);
  const f = pacedFetch(r.inner, { waitMs: 1000, sleep: r.sleep, now: r.now });
  expect((await f('http://x')).status).toBe(200); expect(r.slept).toEqual([16000]);
  const broken = rig([{ status: 500, body: 'internal error' }, OK]);
  expect((await pacedFetch(broken.inner, { sleep: broken.sleep, now: broken.now })('http://x')).status).toBe(500); expect(broken.slept).toEqual([]);
});
