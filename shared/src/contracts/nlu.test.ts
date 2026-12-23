import { NluOutputSchema, ComposerOutputSchema } from './index';

test('nlu schema accepts minimal output', () =>
  expect(NluOutputSchema.safeParse({ intent: 'search', goals: ['search'], patch: [], refs: [], places_raw: [], vague: [] }).success).toBe(true));
test('nlu schema rejects unknown intent', () =>
  expect(NluOutputSchema.safeParse({ intent: 'hack', goals: [], patch: [], refs: [], places_raw: [], vague: [] }).success).toBe(false));
test('nlu schema rejects unknown brief key in patch', () =>
  expect(NluOutputSchema.safeParse({ intent: 'search', goals: [], patch: [{ key: 'phone', raw: 'x', mode: 'explicit' }], refs: [], places_raw: [], vague: [] }).success).toBe(false));
test('composer output enforces length limits', () => {
  expect(ComposerOutputSchema.safeParse({ compare: 'a', message: 'Hẹn {{slot}}' }).success).toBe(true);
  expect(ComposerOutputSchema.safeParse({ compare: 'a'.repeat(601), message: 'x' }).success).toBe(false);
  expect(ComposerOutputSchema.safeParse({ compare: 'a', message: 'x'.repeat(401) }).success).toBe(false);
});
test('patch value: a number or a list of names; any other shape is dropped without rejecting the output', () => {
  const parse = (value: unknown) => NluOutputSchema.parse({ intent: 'search', goals: [], patch: [{ key: 'areas', raw: 'x', mode: 'explicit', value }], refs: [], places_raw: [], vague: [] }).patch[0].value;
  expect(parse(10_000_000)).toBe(10_000_000);
  expect(parse(['Thủ Đức', 'Bình Thạnh'])).toEqual(['Thủ Đức', 'Bình Thạnh']);
  for (const bad of ['10tr', null, { a: 1 }, [1, 2], undefined]) expect(parse(bad)).toBeUndefined();
});
