import { existsSync } from 'node:fs';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import { createContext, type ContextOpts } from './http/context';
import { adminRoutes } from './http/routes/admin';
import { briefRoutes } from './http/routes/brief';
import { chatRoutes } from './http/routes/chat';
import { confirmationRoutes } from './http/routes/confirmations';
import { logRoutes } from './http/routes/log';
import { settingsRoutes } from './http/routes/settings';

export type AppOpts = ContextOpts & { webDist?: string; logger?: FastifyServerOptions['logger'] };

/** Never log bodies or auth headers: the API key arrives in a request body. */
export const LOGGER_REDACT = ['req.headers.authorization', 'req.body.apiKey', '*.apiKey'];

export async function buildApp(opts: AppOpts): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 10 * 1024 * 1024 });
  const c = createContext(opts);

  // `curl -H 'content-type: application/json' -X POST …` with no body is a normal judge call: treat it as {}.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const text = String(body).trim();
    if (!text) return done(null, {});
    // Same protection as Fastify's default parser: drop __proto__ / constructor keys.
    try { done(null, JSON.parse(text, (k, v) => (k === '__proto__' || k === 'constructor' ? undefined : v))); } catch { done(Object.assign(new Error('invalid_json'), { statusCode: 400 }), undefined); }
  });

  // Error bodies are fixed codes: never echo input, stack or provider text (which could contain a key).
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: 'invalid_input' });
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) return reply.code(500).send({ error: 'server_error' });
    const msg = (err as Error).message ?? '';
    const code = /^[a-z_]+$/.test(msg) ? msg : 'bad_request';
    return reply.code(status).send({ error: code });
  });

  chatRoutes(app, c);
  briefRoutes(app, c);
  confirmationRoutes(app, c);
  logRoutes(app, c);
  settingsRoutes(app, c);
  adminRoutes(app, c);

  if (opts.webDist && existsSync(opts.webDist)) {
    await app.register(fastifyStatic, { root: opts.webDist, prefix: '/' });
    app.setNotFoundHandler((req, reply) =>
      req.url.startsWith('/api/') ? reply.code(404).send({ error: 'not_found' }) : reply.sendFile('index.html'));
  }
  return app;
}
