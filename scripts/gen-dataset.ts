/**
 * Writes an app-sized dataset: data/sample.json (kept as is, so the sample task still works) plus generated listings.
 *   npx tsx scripts/gen-dataset.ts                      → data/realistic.json (5,000 generated listings)
 *   npx tsx scripts/gen-dataset.ts --count 20000 --out var/big.json [--seed 7] [--now 2026-12-17T10:00:00+07:00]
 * Use it with  SEED_PATH=data/realistic.json npx tsx server/src/main.ts  (empty DB),
 * or POST the file to /api/admin/import?mode=replace (body limit 10 MB ≈ 12,000 listings).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULTS, generateDataset, serialize } from './dataset/generate';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const root = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const out = arg('out') ?? root('data/realistic.json');
const opts = { count: Number(arg('count') ?? DEFAULTS.count), seed: Number(arg('seed') ?? DEFAULTS.seed), now: arg('now') ?? DEFAULTS.now };
if (!Number.isInteger(opts.count) || opts.count < 0 || !Number.isFinite(opts.seed) || Number.isNaN(Date.parse(opts.now))) {
  console.error('usage: gen-dataset.ts [--count N] [--seed N] [--now ISO-8601 with offset] [--out path]');
  process.exit(1);
}

const base = JSON.parse(readFileSync(root('data/sample.json'), 'utf8'));
const text = serialize(generateDataset(base, opts));
writeFileSync(out, text);
console.log(`${out}: ${JSON.parse(text).listings.length} listings, ${JSON.parse(text).places.length} places, ${(Buffer.byteLength(text) / 1e6).toFixed(1)} MB`);
