import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app';
import type { Step } from '../app/orchestrator/steps';

/**
 * Lets several people try the prototype at once without accounts. The app is built for one user per process, so each
 * browser (an http-only cookie holding a random id) gets its OWN app: own in-memory DB, clock, role, cards and reset.
 * The provider is the exception: the owner sets it once, from this machine, and every visitor's app uses it.
 * The key stays in RAM, and visitors can neither read, replace nor remove it.
 */
export type GatewayOpts = { seed: unknown; webDist?: string; fetch?: typeof fetch; maxVisitors?: number; disabledSteps?: ReadonlySet<Step> };

const COOKIE = 'gf_visitor';
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/;
const MAX_SETTINGS_BYTES = 10_000;

/** A request typed on this machine. Whatever comes through the tunnel carries x-forwarded-for and the public host. */
const isOwner = (req: IncomingMessage) => !req.headers['x-forwarded-for'] && LOCAL_HOST.test(req.headers.host ?? '');

function pathOf(req: IncomingMessage): string | null {
  try { return decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname).replace(/\/+$/, '').toLowerCase() || '/'; } catch { return null; }
}
async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []; let size = 0;
  for await (const c of req) { size += (c as Buffer).length; if (size > MAX_SETTINGS_BYTES) throw new Error('too_large'); chunks.push(c as Buffer); }
  return Buffer.concat(chunks).toString('utf8');
}
function send(res: ServerResponse, status: number, body: string) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }).end(body);
}

export async function createGateway(o: GatewayOpts) {
  const max = o.maxVisitors ?? 30;
  const base = { dbPath: ':memory:', seed: o.seed, disabledSteps: o.disabledSteps, ...(o.fetch && { fetch: o.fetch }) };
  const shell = await buildApp({ ...base, webDist: o.webDist }); // the web page only, never a visitor's data
  await shell.ready();
  /** Insertion order = least recently used first. */
  const apps = new Map<string, Promise<FastifyInstance>>();
  let provider: string | null = null; // the owner's settings body, RAM only

  const configure = (app: FastifyInstance) => (provider
    ? app.inject({ method: 'POST', url: '/api/settings/llm', headers: { 'content-type': 'application/json' }, payload: provider })
    : app.inject({ method: 'DELETE', url: '/api/settings/llm' }));

  function appFor(id: string): Promise<FastifyInstance> {
    const app = apps.get(id) ?? (async () => { const a = await buildApp(base); await a.ready(); if (provider) await configure(a); return a; })();
    apps.delete(id); apps.set(id, app);
    if (apps.size > max) {
      const [oldest, idle] = apps.entries().next().value!;
      apps.delete(oldest); void idle.then((a) => a.close());
    }
    return app;
  }

  /** Owner only: check the settings on the owner's own app, then share exactly what was accepted. */
  async function ownerSettings(req: IncomingMessage, res: ServerResponse, app: FastifyInstance) {
    const body = req.method === 'POST' ? await readBody(req) : null;
    if (body !== null) {
      const r = await app.inject({ method: 'POST', url: '/api/settings/llm', headers: { 'content-type': 'application/json' }, payload: body });
      if (r.statusCode !== 200) return send(res, r.statusCode, r.body);
    }
    provider = body;
    await Promise.all([...apps.values()].map(async (a) => configure(await a)));
    send(res, 200, (await app.inject({ method: 'GET', url: '/api/settings/llm' })).body);
  }

  const server = createServer(async (req, res) => {
    try {
      const path = pathOf(req);
      if (path === null) return send(res, 400, '{"error":"bad_request"}');
      const given = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]*)`).exec(req.headers.cookie ?? '')?.[1] ?? '';
      const id = UUID.test(given) ? given : randomUUID();
      if (id !== given) res.setHeader('set-cookie', `${COOKIE}=${id}; Path=/; Max-Age=86400; HttpOnly; SameSite=Lax`);
      if (!path.startsWith('/api')) return shell.routing(req, res);
      const changesProvider = path === '/api/settings/llm' && req.method !== 'GET' && req.method !== 'HEAD';
      if (changesProvider && !isOwner(req)) return send(res, 403, '{"error":"shared_settings"}');
      const app = await appFor(id);
      if (changesProvider && (req.method === 'POST' || req.method === 'DELETE')) return await ownerSettings(req, res, app);
      app.routing(req, res);
    } catch {
      if (!res.headersSent) send(res, 500, '{"error":"server_error"}'); // fixed code: never echo input
    }
  });

  return {
    server,
    visitors: () => apps.size,
    async close() {
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
      await Promise.all([shell.close(), ...[...apps.values()].map(async (a) => (await a).close())]);
    },
  };
}
