import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Disqualification gate: sample-task facts may live only in tests and data/sample.json.
// Production code must not contain dataset ids (listings L…, places P…, owners U…).
const root = fileURLToPath(new URL('../../', import.meta.url));
const ID = /\b(?:L\d{3}|P\d{2}|U\d{3})\b/;
function* prodFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (name !== 'test' && name !== 'node_modules') yield* prodFiles(p); }
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) yield p;
  }
}
test('no dataset ids in production source', () => {
  const hits = ['shared/src', 'server/src', 'web/src'].flatMap((d) => [...prodFiles(join(root, d))])
    .filter((f) => ID.test(readFileSync(f, 'utf8'))).map((f) => f.slice(root.length));
  expect(hits).toEqual([]);
});
