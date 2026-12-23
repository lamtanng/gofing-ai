/**
 * fetch for the measuring scripts only (never the app): calls are spaced out, and a call the provider refuses
 * for rate is waited out and sent again. A run then measures the model, not the provider's per-minute limit.
 */
export type PaceOpts = {
  /** Least time between the starts of two calls, across every caller sharing this fetch. 0 = no spacing. */
  gapMs?: number;
  /** How many times a rate refusal is retried. Once a call used them all, later calls are sent once, until one is answered. */
  retries?: number;
  /** Wait before retry n is n × waitMs, or what the provider asks for when that is longer. */
  waitMs?: number;
  /** Deadline of one attempt. It replaces the caller's signal, whose deadline would count the waiting. */
  attemptMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  onWait?: (ms: number, attempt: number) => void;
};
export type PacedFetch = typeof fetch & { /** Rate refusals waited out so far. */ waits(): number };

// Gateways wrap the provider's 429 in a 5xx ("http 503: [model] [429]: … exceeded your current quota … (reset after 2s)").
const RATE = /\b429\b|quota|rate.?limit|too many requests|high demand|overloaded|"UNAVAILABLE"/i; // or: the model is overloaded for now
const RESET = /reset after (\d+(?:\.\d+)?)\s*s/i;

export function pacedFetch(inner: typeof fetch, o: PaceOpts = {}): PacedFetch {
  const { gapMs = 0, retries = 4, waitMs = 15_000, attemptMs = 20_000 } = o;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = o.now ?? Date.now;
  let gate: Promise<void> = Promise.resolve(); let next = 0; let waits = 0;
  let spent = false; // a call was refused through every retry: stop waiting until the provider answers again
  // One caller at a time passes the gate, so concurrent callers cannot start together.
  const turn = () => (gate = gate.then(async () => { const w = next - now(); if (w > 0) await sleep(w); next = now() + gapMs; }));

  const f = (async (u: Parameters<typeof fetch>[0], init?: RequestInit) => {
    for (let attempt = 1; ; attempt++) {
      if (gapMs) await turn();
      const res = await inner(u, init?.signal ? { ...init, signal: AbortSignal.timeout(attemptMs) } : init);
      if (res.ok) { spent = false; return res; }
      if (spent || attempt > retries) { spent ||= attempt > retries; return res; }
      const body = await res.clone().text().catch(() => '');
      if (res.status !== 429 && !(res.status >= 500 && RATE.test(body))) return res;
      const wait = Math.max(waitMs * attempt, Number(RESET.exec(body)?.[1] ?? 0) * 1000);
      waits++; o.onWait?.(wait, attempt);
      await sleep(wait);
    }
  }) as PacedFetch;
  f.waits = () => waits;
  return f;
}
