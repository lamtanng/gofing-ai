import { extractJson } from './extractJson';

test('extractJson handles fences and prose', () => {
  expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  expect(extractJson('Đây là kết quả: {"a":1} nhé')).toEqual({ a: 1 });
  expect(extractJson('không có json')).toBeNull();
});
test('plain JSON, nested objects and braces inside strings', () => {
  expect(extractJson(' {"a":{"b":[1,2]},"s":"x}y{"} ')).toEqual({ a: { b: [1, 2] }, s: 'x}y{' });
  expect(extractJson('trước {"a":"có \\"ngoặc\\" }"} sau')).toEqual({ a: 'có "ngoặc" }' });
});
test('unfenced ``` without language tag; first valid object wins over a broken one', () => {
  expect(extractJson('```\n{"a":2}\n```')).toEqual({ a: 2 });
  expect(extractJson('{bad json} rồi {"ok":true}')).toEqual({ ok: true });
});
test('truncated JSON → null; arrays are not accepted as top level', () => {
  expect(extractJson('{"a":1, "b":')).toBeNull();
  expect(extractJson('[1,2]')).toBeNull();
});
