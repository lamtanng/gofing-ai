import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp, LOGGER_REDACT } from './app';
import { parseDisabledSteps } from './app/orchestrator/steps';

const root = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const PORT = Number(process.env.PORT ?? 8080);
// DB lives outside data/ so a volume on it never hides the bundled sample dataset.
const DB_PATH = process.env.DB_PATH ?? root('var/gofind.db');
const SEED_PATH = process.env.SEED_PATH ?? root('data/sample.json');
const disabledSteps = parseDisabledSteps(process.env.DISABLED_STEPS);
if (disabledSteps.size) console.warn(`DISABLED_STEPS (testing only): ${[...disabledSteps].join(', ')}`);

mkdirSync(dirname(DB_PATH), { recursive: true });
const seed = JSON.parse(readFileSync(SEED_PATH, 'utf8'));
const app = await buildApp({
  dbPath: DB_PATH, seed, disabledSteps, webDist: process.env.WEB_DIST ?? root('web/dist'),
  // Request/response lines only (method, url, status, time) — bodies are never logged.
  logger: { level: process.env.LOG_LEVEL ?? 'info', redact: LOGGER_REDACT },
});
await app.listen({ port: PORT, host: '0.0.0.0' });
