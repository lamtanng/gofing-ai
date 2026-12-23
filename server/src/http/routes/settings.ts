import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context';

const LlmBody = z.object({ baseUrl: z.string().max(500), model: z.string().max(200), apiKey: z.string().max(500) }).strict();

/** The key is accepted here, kept in RAM by the key store, and only ever returned masked. */
export function settingsRoutes(app: FastifyInstance, c: Ctx) {
  app.get('/api/settings/llm', async () => c.keys.masked());
  app.post('/api/settings/llm', async (req) => {
    const body = LlmBody.safeParse(req.body ?? {});
    if (!body.success) throw Object.assign(new Error('invalid_settings'), { statusCode: 400 });
    try {
      c.keys.set(body.data);
    } catch (e) {
      throw Object.assign(new Error((e as Error).message), { statusCode: 400 }); // fixed codes from the key store, never input
    }
    c.orchestrator.clearCache();
    return c.keys.masked();
  });
  app.delete('/api/settings/llm', async () => { c.keys.clear(); c.orchestrator.clearCache(); return c.keys.masked(); });
  app.post('/api/settings/llm/test', async () => {
    const r = await c.llm.testConnection();
    return { ok: r.ok, json_mode: r.jsonMode, ...(r.error && { error: r.error }) };
  });
}
