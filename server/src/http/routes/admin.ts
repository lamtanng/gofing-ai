import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context';

const RoleBody = z.discriminatedUnion('role', [
  z.object({ role: z.literal('guest') }),
  z.object({ role: z.literal('renter'), user_id: z.string().regex(/^[\w.-]{1,40}$/).optional() }),
  z.object({ role: z.literal('owner'), owner_id: z.string().regex(/^[\w.-]{1,40}$/) }),
]);
const ClockBody = z.object({ iso: z.string().max(40).nullable() });
const TaskBody = z.object({ task_id: z.string().regex(/^[\w.-]{1,40}$/) });
const ImportQuery = z.object({ mode: z.enum(['append', 'replace']).default('append') });

/** Judge tools (spec §12): import, sessions, reset, role, clock, task id. */
export function adminRoutes(app: FastifyInstance, c: Ctx) {
  app.post('/api/admin/import', async (req, reply) => {
    const { mode } = ImportQuery.parse(req.query ?? {});
    const r = c.importData(req.body, mode);
    return r.errors.some((e) => e.index === -1) ? reply.code(400).send(r) : r;
  });
  app.post('/api/admin/new-session', async () => { c.orchestrator.newSession(); return { ok: true }; });
  app.post('/api/admin/reset', async () => { c.reset(); return { ok: true }; });
  app.post('/api/admin/role', async (req) => {
    const b = RoleBody.parse(req.body ?? {});
    const v = b.role === 'owner' ? { role: b.role, user_id: b.owner_id, owner_id: b.owner_id }
      : b.role === 'renter' ? { role: b.role, user_id: b.user_id ?? 'renter' } : { role: b.role, user_id: 'guest' };
    c.setViewer(v);
    return v;
  });
  app.post('/api/admin/clock', async (req) => {
    const { iso } = ClockBody.parse(req.body ?? {});
    if (iso === null) c.clock.clear();
    else {
      try { c.clock.set(iso); } catch { throw Object.assign(new Error('invalid_clock'), { statusCode: 400 }); }
    }
    return { set_iso: c.clock.state()?.set_iso ?? null, now: c.clock.now().toISOString() };
  });
  app.post('/api/admin/task', async (req) => {
    const { task_id } = TaskBody.parse(req.body ?? {});
    c.telemetry.setTask(task_id);
    return { task_id };
  });
}
