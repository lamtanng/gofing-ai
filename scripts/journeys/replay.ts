/**
 * Replays the answers a real model gave in an earlier run of the journeys (REPLAY=<folder of that run>), so a change
 * in code can be checked against those same readings at no cost. It says nothing about a change of prompt: for that
 * the journeys have to be played against the model again.
 */
const MARK = '⇠ model trả: ';

/** The model's answers in one journey transcript, by step: "[3] 👤 …" followed by one "⇠ model trả: …" line per call. */
export function recordedAnswers(transcript: string): Map<number, string[]> {
  const out = new Map<number, string[]>();
  let step = 0;
  for (const line of transcript.split('\n')) {
    const head = /^\[(\d+)\] /.exec(line);
    if (head) { step = Number(head[1]); continue; }
    const t = line.trimStart();
    if (!step || !t.startsWith(MARK)) continue;
    out.set(step, [...(out.get(step) ?? []), t.slice(MARK.length).replace(/…$/, '')]);
  }
  return out;
}

/** A provider that answers each call of the current step with the next answer recorded for it; with none left it is "down". */
export function replayFetch(answers: Map<number, string[]>, step: () => number): typeof fetch {
  const used = new Map<number, number>();
  return (async () => {
    const s = step();
    const i = used.get(s) ?? 0;
    used.set(s, i + 1);
    const content = answers.get(s)?.[i];
    if (content === undefined) return new Response('{"error":"nothing recorded for this call"}', { status: 503, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}
