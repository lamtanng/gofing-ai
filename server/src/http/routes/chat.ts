import { z } from 'zod';
import type { AssistantBlock, ListingView } from '@gofind/shared/contracts';
import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context';

const ChatBody = z.object({
  text: z.string().max(4000).optional(),
  quick_reply: z.object({ question_id: z.string().max(200), value: z.string().max(500) }).optional(),
}).strict().refine((b) => b.text !== undefined || b.quick_reply !== undefined);

export function chatRoutes(app: FastifyInstance, c: Ctx) {
  app.post('/api/chat', async (req) => c.orchestrator.handleTurn(ChatBody.parse(req.body ?? {})));

  /** History is re-rendered for the CURRENT role: stored listing blocks are re-masked via listingService.toView. */
  app.get('/api/session', async () => {
    const v = c.viewer();
    const s = c.orchestrator.sessions.current(v.user_id, c.clock.now().toISOString());
    const remask = (b: AssistantBlock): AssistantBlock => {
      // Cards are shown as they are now (token re-issued by an edit, used, cancelled), not as stored.
      if (b.type === 'confirmation') return { ...b, card: c.gate.get(b.card.id) ?? b.card };
      if (b.type !== 'listings') return b;
      const items = b.items.flatMap((it: ListingView) => {
        const l = c.svc.byId(it.id);
        if (!l) return [];
        return [c.svc.toView(l, v, { labels: it.labels, ...(it.distance && { distance: it.distance }), ...(it.score !== undefined && { score: it.score }) })];
      });
      return { ...b, items };
    };
    return {
      messages: c.orchestrator.sessions.messages(s.id).map((m) => ({ role: m.role, text: m.text, ...(m.blocks && { blocks: m.blocks.map(remask) }) })),
      viewer: v,
      task_id: c.telemetry.ctx().task_id,
      now: c.clock.now().toISOString(),
    };
  });

  app.get('/api/listings', async () => { const v = c.viewer(); return c.svc.all().map((l) => c.svc.toView(l, v)); });
}
