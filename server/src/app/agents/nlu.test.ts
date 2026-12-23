import { createCachedLlm } from './cachedLlm';
import { runNlu } from './nlu';
import { NLU_ANSWER_RULE, NLU_STATE_RULE, NLU_SYSTEM } from './prompts';
import { llmFailing, llmReturning } from './testkit';

const validNluJson = JSON.stringify({ intent: 'search', goals: ['search'], patch: [{ key: 'areas', raw: 'Bình Thạnh', mode: 'explicit' }], refs: [], places_raw: [], vague: [] });
const I = { text: 'tìm nhà Bình Thạnh 2pn', briefSummary: '', recent: [] as string[] };

// plan cases
test('nlu invalid twice → rule fallback, 2 calls logged (second retry_of first)', async () => {
  const l = llmReturning(['oops', 'still bad']);
  const r = await runNlu(l, I);
  expect(r.source).toBe('rule'); expect(r.call_ids).toHaveLength(2);
  expect(l.reqs[1]).toMatchObject({ retry_of: 'C1', max_tokens: 300 });
  expect(r.output.patch.map((p) => p.key)).toEqual(expect.arrayContaining(['areas', 'bedrooms']));
});
test('identical nlu input → cache hit, no new call, hit counted', async () => {
  const inner = llmReturning([validNluJson]); let hits = 0;
  const l = createCachedLlm(inner, () => hits++);
  await runNlu(l, I); const n = inner.reqs.length; const r = await runNlu(l, I);
  expect(inner.reqs.length).toBe(n); expect(hits).toBe(1); expect(r.call_ids).toEqual([]); expect(r.source).toBe('model');
});

// edge cases
test('valid output on first try → model source, prompt shape', async () => {
  const l = llmReturning(['```json\n' + validNluJson + '\n```']);
  const r = await runNlu(l, { text: 'tìm nhà Bình Thạnh', briefSummary: 'areas=Quận 3', recent: ['trước đó'] });
  expect(r).toMatchObject({ source: 'model', call_ids: ['C1'] });
  expect(l.reqs[0]).toMatchObject({ agent: 'nlu', purpose: 'nlu', system: NLU_SYSTEM, max_tokens: 200, json: true });
  expect(l.reqs[0].user).toMatch(/^<data>.*<\/data>$/s); expect(l.reqs[0].user).toContain('areas=Quận 3');
});
test('schema-invalid JSON (unknown brief key) counts as invalid', async () => {
  const bad = JSON.stringify({ ...JSON.parse(validNluJson), patch: [{ key: 'salary', raw: 'x', mode: 'explicit' }] });
  expect((await runNlu(llmReturning([bad, bad]), I)).source).toBe('rule');
});
test('provider error → rule fallback at once (no retry)', async () => {
  const l = llmFailing();
  const r = await runNlu(l, I);
  expect(r).toMatchObject({ source: 'rule', call_ids: ['E1'] }); expect(l.reqs).toHaveLength(1);
});
test('user text is truncated and recent capped before going to the model', async () => {
  const l = llmReturning([validNluJson]);
  await runNlu(l, { text: 'a'.repeat(5000), briefSummary: '', recent: ['1', '2', '3', '4', '5'] });
  expect(l.reqs[0].user.length).toBeLessThan(1500); expect(l.reqs[0].user).not.toContain('"1"');
});
test('a pending question goes to the model with numbered options and its rule; without one nothing is added', async () => {
  const l = llmReturning([validNluJson]);
  await runNlu(l, { ...I, pending: { question: 'Dùng giá trị nào?', options: ['Gò Vấp', 'Quận 3 <b> 0901234567'] } });
  const data = JSON.parse(l.reqs[0].user.replace(/^<data>|<\/data>$/g, ''));
  expect(data.question).toBe('Dùng giá trị nào?'); expect(data.options[0]).toBe('1. Gò Vấp');
  expect(data.options[1]).not.toMatch(/0901234567|</); // option labels can come from listing data
  expect(l.reqs[0].system).toContain('"answer"');
  const plain = llmReturning([validNluJson]); await runNlu(plain, I);
  expect(plain.reqs[0].system).toBe(NLU_SYSTEM); expect(plain.reqs[0].user).not.toContain('options');
});

const sent = (l: ReturnType<typeof llmReturning>) => JSON.parse(l.reqs[0].user.replace(/^<data>|<\/data>$/g, ''));
test('what is on screen goes to the model with its rule; nothing on screen adds nothing', async () => {
  const l = llmReturning([validNluJson]);
  await runNlu(l, { ...I, state: { list: 3, focus: 2, card: 'T7 19/12 10:00 <b> 0901234567' } });
  expect(sent(l).state).toMatchObject({ list: 3, focus: 2 });
  expect(sent(l).state.card).toMatch(/^T7 19\/12 10:00/); expect(sent(l).state.card).not.toMatch(/0901234567|</);
  expect(l.reqs[0].system).toBe(NLU_SYSTEM + NLU_STATE_RULE);
  for (const state of [undefined, { list: 0 }]) {
    const plain = llmReturning([validNluJson]); await runNlu(plain, { ...I, ...(state && { state }) });
    expect(plain.reqs[0].system).toBe(NLU_SYSTEM); expect(plain.reqs[0].user).not.toContain('state');
  }
});
test('screen state: a focus outside the list is dropped; a waiting viewing alone is still sent', async () => {
  const a = llmReturning([validNluJson]); await runNlu(a, { ...I, state: { list: 3, focus: 5 } });
  expect(sent(a).state).toEqual({ list: 3 });
  const b = llmReturning([validNluJson]); await runNlu(b, { ...I, state: { list: 0, card: 'CN 20/12 09:00' } });
  expect(sent(b).state).toEqual({ list: 0, card: 'CN 20/12 09:00' });
});
test('screen state and a pending question each bring their own rule', async () => {
  const l = llmReturning([validNluJson]);
  await runNlu(l, { ...I, state: { list: 2 }, pending: { question: 'Xem ngày nào?', options: ['T7 19/12', 'CN 20/12'] } });
  expect(l.reqs[0].system).toBe(NLU_SYSTEM + NLU_STATE_RULE + NLU_ANSWER_RULE);
});
test('screen state: a confirmed viewing alone is sent, scrubbed and cut like the card', async () => {
  const l = llmReturning([validNluJson]);
  await runNlu(l, { ...I, state: { list: 0, booked: 'CN 20/12 09:00 <i> 0901234567' } });
  expect(sent(l).state.list).toBe(0); expect(sent(l).state.booked).toMatch(/^CN 20\/12 09:00/); expect(sent(l).state.booked).not.toMatch(/0901234567|</);
  expect(l.reqs[0].system).toBe(NLU_SYSTEM + NLU_STATE_RULE);
});
test('owners of the listings shown go to the model by position: names only, no digits or markup, cut short', async () => {
  const l = llmReturning([validNluJson]);
  await runNlu(l, { ...I, state: { list: 3, owners: ['Anh Phúc', 'Chị Lan 0912 345 678', '<b>Anh Tuấn</b> (môi giới) tên rất dài quá ba mươi ký tự'] } });
  const owners: string[] = sent(l).state.owners;
  expect(owners.slice(0, 2)).toEqual(['Anh Phúc', 'Chị Lan']);
  expect(owners[2]).toMatch(/^bAnh Tuấnb|^Anh Tuấn/); expect(owners[2].length).toBeLessThanOrEqual(30);
  expect(JSON.stringify(owners)).not.toMatch(/\d|<|>/);
});
test('no owners without listings on screen, and never more names than listings', async () => {
  const a = llmReturning([validNluJson]); await runNlu(a, { ...I, state: { list: 0, card: 'CN 20/12 09:00', owners: ['Anh Phúc'] } });
  expect(sent(a).state.owners).toBeUndefined();
  const b = llmReturning([validNluJson]); await runNlu(b, { ...I, state: { list: 2, owners: ['Anh A', 'Chị B', 'Anh C'] } });
  expect(sent(b).state.owners).toEqual(['Anh A', 'Chị B']);
});
