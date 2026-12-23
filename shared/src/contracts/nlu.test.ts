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
test('patch value: a list of names or a pet; any other shape, a number included, is dropped without rejecting the output', () => {
  const parse = (value: unknown) => NluOutputSchema.parse({ intent: 'search', goals: [], patch: [{ key: 'areas', raw: 'x', mode: 'explicit', value }], refs: [], places_raw: [], vague: [] }).patch[0].value;
  expect(parse(['Thủ Đức', 'Bình Thạnh'])).toEqual(['Thủ Đức', 'Bình Thạnh']);
  expect(parse('dog')).toBe('dog'); // pet
  for (const bad of ['10tr', 10_000_000, null, { a: 1 }, [1, 2], undefined]) expect(parse(bad)).toBeUndefined();
});
test('answer: the number of the chosen option; anything else is dropped', () => {
  const parse = (answer: unknown) => NluOutputSchema.parse({ intent: 'unknown', goals: [], patch: [], refs: [], places_raw: [], vague: [], answer }).answer;
  expect(parse(2)).toBe(2); for (const bad of ['mới', 0, 1.5, null, undefined]) expect(parse(bad)).toBeUndefined();
});
test('nlu schema knows the question about what was done', () =>
  expect(NluOutputSchema.safeParse({ intent: 'ask_status', goals: [], patch: [], refs: [], places_raw: [], vague: [] }).success).toBe(true));
test('empty lists and the mode may be left out; an intent is still required', () => {
  expect(NluOutputSchema.parse({ intent: 'book', patch: [{ key: 'viewing_date', raw: 'ba bữa nữa', plain: '3 ngày nữa' }], refs: [{ raw: 'căn đó', index: null }] }))
    .toEqual({ intent: 'book', goals: [], patch: [{ key: 'viewing_date', raw: 'ba bữa nữa', plain: '3 ngày nữa', mode: 'explicit' }], refs: [{ raw: 'căn đó' }], places_raw: [], vague: [] });
  expect(NluOutputSchema.safeParse({ goals: ['search'] }).success).toBe(false);
});
test('ask_slots and ask_distance are intents of their own', () => {
  for (const intent of ['ask_slots', 'ask_distance']) expect(NluOutputSchema.safeParse({ intent }).success).toBe(true);
});
test('a reference says how the listing is pointed at; an unknown way is dropped without rejecting the output', () => {
  const out = NluOutputSchema.parse({ intent: 'select', refs: [
    { raw: 'căn này', by: 'current' }, { raw: 'căn 2', by: 'order', index: 1 }, { raw: 'căn của a Tài', by: 'owner', owner: 'Anh Tài' },
    { raw: 'mấy căn này', by: 'all' }, { raw: 'căn 7.5 tr', by: 'other' }] });
  expect(out.refs.map((r) => r.by)).toEqual(['current', 'order', 'owner', 'all', 'other']); expect(out.refs[2].owner).toBe('Anh Tài');
  const odd = NluOutputSchema.parse({ intent: 'select', refs: [{ raw: 'căn này', by: 'nearest', owner: 7 }] });
  expect(odd.refs).toEqual([{ raw: 'căn này' }]);
});
test('cancel is an intent of its own', () => { expect(NluOutputSchema.safeParse({ intent: 'cancel' }).success).toBe(true); });
test('topic: what a question about a listing is about; an unknown topic is dropped without rejecting the output', () => {
  const parse = (topic: unknown) => NluOutputSchema.parse({ intent: 'ask_listing_info', topic }).topic;
  for (const topic of ['contact', 'price', 'pet', 'other']) expect(parse(topic)).toBe(topic);
  expect(parse('horoscope')).toBeUndefined(); expect(parse(3)).toBeUndefined();
});
