import { NluOutputSchema, ComposerOutputSchema } from '@gofind/shared/contracts';
import { mockResponder } from './mock';
import { runComposer } from './composer';
import { runNlu } from './nlu';
import { wrapData } from './prompts';

const asLlm = () => {
  let n = 0;
  return { async call(req: any) { n++; return { ok: true as const, text: mockResponder(req), call_id: `M${n}`, usage: { input: 1, output: 1, cached: 0 } }; } };
};
test('nlu mock = rule parser output, accepted by runNlu as valid JSON', async () => {
  const r = await runNlu(asLlm(), { text: 'tìm căn ở Bình Thạnh 2 phòng ngủ', briefSummary: '', recent: [] });
  expect(r.source).toBe('model'); expect(r.call_ids).toEqual(['M1']);
  expect(r.output.patch.map((p) => p.key)).toEqual(['areas', 'bedrooms']);
});
test('composer mock = template, passes validation on first try', async () => {
  const card = { id: 'L1', area: 'Khu A', price: '10 triệu', br: 2, m2: 60, stale: true, pet: 'cat_ok', feat: [] };
  const r = await runComposer(asLlm(), { top: [card], best: 'L1', owner_name: 'Anh Minh', ask: ['giá hiện tại'] }, { compact: false, subtask_id: 'S8' });
  expect(r).toMatchObject({ source: 'model', call_ids: ['M1'] });
});
test('unknown agent or broken data → a valid empty answer, never a throw', () => {
  expect(NluOutputSchema.safeParse(JSON.parse(mockResponder({ agent: 'nlu', user: 'garbage' } as any))).success).toBe(true);
  expect(ComposerOutputSchema.safeParse(JSON.parse(mockResponder({ agent: 'composer', user: wrapData({}) } as any))).success).toBe(true);
  expect(mockResponder({ agent: 'connection_test', user: '' } as any)).toBe('{"ok":true}');
});
