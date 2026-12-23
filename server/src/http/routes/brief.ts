import { z } from 'zod';
import { BriefKeySchema, type BriefKey } from '@gofind/shared/contracts';
import type { FastifyInstance } from 'fastify';
import { applyPatch, removeCriterion } from '../../core/brief/stateMachine';
import type { Ctx } from '../context';

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const VALUE: Record<BriefKey, z.ZodTypeAny> = {
  areas: z.array(z.string().min(1).max(60)).min(1).max(10),
  budget_max_vnd: z.number().int().positive().max(1e10),
  budget_min_vnd: z.number().int().nonnegative().max(1e10),
  bedrooms: z.number().int().min(0).max(20),
  size_min_m2: z.number().positive().max(10000),
  pet: z.enum(['cat', 'dog', 'both', 'none']),
  landmark: z.string().min(1).max(60),
  viewing_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  viewing_time: z.union([HHMM, z.tuple([HHMM, HHMM])]),
};

export function briefRoutes(app: FastifyInstance, c: Ctx) {
  const user = () => c.viewer().user_id;
  const briefs = c.orchestrator.briefs;
  app.get('/api/brief', async () => briefs.load(user()));

  /** Brief editor: the judge/user sets a value directly → confirmed, source brief_editor. */
  app.patch<{ Params: { key: string } }>('/api/brief/:key', async (req) => {
    const key = BriefKeySchema.parse(req.params.key);
    const { value } = z.object({ value: VALUE[key] }).parse(req.body ?? {});
    if (key === 'landmark' && !c.svc.places().some((p) => p.id === value)) throw Object.assign(new Error('unknown_place'), { statusCode: 400 });
    const next = applyPatch(briefs.load(user()), [{ key, value, mode: 'explicit', source: 'brief_editor', raw: JSON.stringify(value) }], c.clock.now()).brief;
    briefs.save(user(), next);
    return next;
  });
  app.delete<{ Params: { key: string } }>('/api/brief/:key', async (req) => {
    const key = BriefKeySchema.parse(req.params.key);
    const next = removeCriterion(briefs.load(user()), key);
    briefs.save(user(), next);
    return next;
  });
  /** "Xoá toàn bộ trí nhớ": brief + seen ids of this user. */
  app.delete('/api/brief', async () => { briefs.clear(user()); return {}; });
}
