import { randomBytes, randomUUID } from 'node:crypto';
import type { Viewer } from '@gofind/shared/contracts';
import { mockResponder } from '../app/agents/mock';
import type { Step } from '../app/orchestrator/steps';
import { createOrchestrator } from '../app/orchestrator/turn';
import { createTools } from '../app/tools/registry';
import { availableSlots, isForRent } from '../core/search/slots';
import { createClock } from '../infra/clock';
import { openDb, wipe } from '../infra/db/db';
import { createActionGate } from '../infra/gate/actionGate';
import { importDataset } from '../infra/listings/importer';
import { createListingService } from '../infra/listings/listingService';
import { createLlm } from '../infra/llm/client';
import { createKeyStore } from '../infra/llm/keyStore';
import { createAppStateRepo } from '../infra/repos/appState';
import { createCommitLogRepo } from '../infra/repos/commitLog';
import { createTelemetry } from '../infra/repos/telemetry';

export type ContextOpts = {
  dbPath: string;
  /** HMAC secret for phone hashes; when absent a random one is generated once and kept in app_state. */
  secret?: string;
  fetch?: typeof fetch;
  /** Dataset loaded when the listings table is empty, and again after a judge reset. */
  seed?: unknown;
  realNow?: () => number;
  /** test switch, see app/orchestrator/steps.ts */
  disabledSteps?: ReadonlySet<Step>;
};

const DEFAULT_VIEWER: Viewer = { role: 'guest', user_id: 'guest' };
const KEEP_ON_RESET = ['clock', 'hash_secret'];

/** Wires every module once per process. The API key lives only in `keys` (process RAM). */
export function createContext(o: ContextOpts) {
  const realNow = o.realNow ?? Date.now;
  const db = openDb(o.dbPath);
  const appState = createAppStateRepo(db);
  const secret = o.secret ?? appState.get<string>('hash_secret') ?? (() => {
    const s = randomBytes(32).toString('hex');
    appState.set('hash_secret', s);
    return s;
  })();
  const clock = createClock(appState, realNow);
  const svc = createListingService(db, secret);
  const telemetry = createTelemetry(db);
  const keys = createKeyStore();
  const llm = createLlm({ fetch: o.fetch ?? ((...a) => fetch(...a)), keys, telemetry, mock: mockResponder });
  const commits = createCommitLogRepo(db);
  const viewer = (): Viewer => appState.get<Viewer>('viewer') ?? DEFAULT_VIEWER;
  const nowIso = () => clock.now().toISOString();

  /** Executors re-check the slot against the listing at execution time; params come from the DB via the gate. */
  const gate = createActionGate({
    db, realNow: () => new Date(realNow()), actor: viewer,
    executors: {
      book_viewing: (p, confirmation_id) => {
        const l = svc.byId(p.listing_id);
        if (!l || !isForRent(l)) throw new Error('listing_unavailable');
        if (!availableSlots(l, null, clock.now(), commits.bookedKeys()).includes(p.slot)) throw new Error('slot_unavailable');
        const id = `BK-${randomUUID()}`;
        commits.book({ id, listing_id: p.listing_id, slot: p.slot, user_id: viewer().user_id, confirmation_id, at: nowIso() });
        return { booking_id: id, listing_id: p.listing_id, slot: p.slot };
      },
      send_message: (p, confirmation_id) => {
        const l = svc.byId(p.listing_id);
        if (!l || !isForRent(l)) throw new Error('listing_unavailable');
        if (p.slot && new Date(p.slot) <= clock.now()) throw new Error('slot_unavailable'); // it would propose an hour that has passed
        const id = `SM-${randomUUID()}`;
        commits.sendMessage({ id, listing_id: p.listing_id, text: p.text, user_id: viewer().user_id, confirmation_id, at: nowIso() });
        return { message_id: id, listing_id: p.listing_id };
      },
    },
  });
  const tools = createTools({ svc, gate, now: () => clock.now(), bookedKeys: commits.bookedKeys });
  const orchestrator = createOrchestrator({ db, svc, gate, llm, tools, telemetry, clock: () => clock.now(), viewer, secret, disabledSteps: o.disabledSteps });

  const ctx = {
    db, appState, clock, svc, telemetry, keys, llm, commits, gate, tools, orchestrator, viewer,
    /** A card is confirmed by the user it was made for: another user starts without it. */
    setViewer(v: Viewer) {
      if (v.user_id !== viewer().user_id) for (const c of gate.listPending()) gate.cancel(c.id);
      appState.set('viewer', v);
    },
    /** Import `replace` hook (spec §17.7): pending cards, last results and seen ids refer to the old data. */
    onReplace() {
      for (const c of gate.listPending()) gate.cancel(c.id);
      orchestrator.sessions.resetResultsAll();
      orchestrator.briefs.clearSeenAll();
    },
    importData(json: unknown, mode: 'append' | 'replace') {
      const r = importDataset(svc, json, mode, { onReplace: () => ctx.onReplace() });
      orchestrator.clearCache();
      return r;
    },
    /** Judge reset: wipe all data (the judge clock and hash secret stay; the key stays in RAM), then re-seed. */
    reset() {
      wipe(db, KEEP_ON_RESET);
      orchestrator.clearCache();
      if (o.seed) importDataset(svc, o.seed, 'replace', { onReplace() {} });
    },
  };
  if (o.seed && svc.all().length === 0) importDataset(svc, o.seed, 'replace', { onReplace() {} });
  return ctx;
}
export type Ctx = ReturnType<typeof createContext>;
