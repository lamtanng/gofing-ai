import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseDisabledSteps } from '../app/orchestrator/steps';
import { createGateway } from './gateway';

const root = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const PORT = Number(process.env.PORT ?? 8085);
const disabledSteps = parseDisabledSteps(process.env.DISABLED_STEPS);
if (disabledSteps.size) console.warn(`DISABLED_STEPS (testing only): ${[...disabledSteps].join(', ')}`);
const gateway = await createGateway({
  disabledSteps,
  seed: JSON.parse(readFileSync(process.env.SEED_PATH ?? root('data/sample.json'), 'utf8')),
  webDist: process.env.WEB_DIST ?? root('web/dist'),
});
// Loopback only: the tunnel runs on this machine, nothing on the local network should reach it.
gateway.server.listen(PORT, '127.0.0.1', () => console.log(`share gateway: http://localhost:${PORT} (set the provider in Settings here, once)`));
