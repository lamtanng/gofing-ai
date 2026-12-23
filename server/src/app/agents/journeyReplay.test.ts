import { expect, test } from 'vitest';
import { recordedAnswers, replayFetch } from '../../../../scripts/journeys/replay';

const TRANSCRIPT = `# X01 — thử
\n[1] 👤 tìm nhà
   ⇢ gửi model: <data>{"text":"tìm nhà"}</data>
   ⇠ model trả: {"intent":"search"}
   🤖 Mình đang có 22 căn cho thuê.
\n[2] 👤 (bấm) Gò Vấp
   🤖 Mình tìm được 3 căn.
\n[3] 👤 so sánh rồi soạn tin
   ⇢ gửi model: <data>{"text":"so sánh rồi soạn tin"}</data>
   ⇠ model trả: \`\`\`json {"intent":"compare"} \`\`\` Giải thích: ⇠ model trả: không phải dòng mới
   ⇢ gửi model: <data>{"listings":[]}</data>
   ⇠ model trả: {"comparison":"dài quá nên bị cắt…
`;

test('the answers the model gave are read per step, in the order of the calls', () => {
  const a = recordedAnswers(TRANSCRIPT);
  expect(a.get(1)).toEqual(['{"intent":"search"}']);
  expect(a.get(2)).toBeUndefined();
  expect(a.get(3)).toEqual(['```json {"intent":"compare"} ``` Giải thích: ⇠ model trả: không phải dòng mới', '{"comparison":"dài quá nên bị cắt']);
});

test('replay answers each call of a step with the next recorded answer, as a chat completion', async () => {
  let step = 3;
  const f = replayFetch(recordedAnswers(TRANSCRIPT), () => step);
  const first = await f('http://replay.invalid/v1/chat/completions', { method: 'POST', body: '{}' });
  expect(first.status).toBe(200);
  expect((await first.json()).choices[0].message.content).toContain('"intent":"compare"');
  expect((await (await f('http://replay.invalid/v1/chat/completions', { method: 'POST', body: '{}' })).json()).choices[0].message.content).toContain('comparison');
  step = 1;
  expect((await (await f('http://replay.invalid/v1/chat/completions', { method: 'POST', body: '{}' })).json()).choices[0].message.content).toBe('{"intent":"search"}');
});

test('a call nothing was recorded for fails, so the turn runs on the rules and the gap is visible', async () => {
  const f = replayFetch(recordedAnswers(TRANSCRIPT), () => 2);
  expect((await f('http://replay.invalid/v1/chat/completions', { method: 'POST', body: '{}' })).status).toBe(503);
  const g = replayFetch(recordedAnswers(TRANSCRIPT), () => 1);
  await g('http://replay.invalid/v1/chat/completions', { method: 'POST', body: '{}' });
  expect((await g('http://replay.invalid/v1/chat/completions', { method: 'POST', body: '{}' })).status).toBe(503);
});
