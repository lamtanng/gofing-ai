import type { FastifyInstance } from 'fastify';
import { exportLog } from '../../infra/log/export';
import type { Ctx } from '../context';

export function logRoutes(app: FastifyInstance, c: Ctx) {
  const plans = c.orchestrator.plans;
  app.get('/api/log', async () => {
    const { task_id } = c.telemetry.ctx();
    return { task_id, latest_plan_id: plans.latest(task_id), calls: c.telemetry.calls(task_id), readings: c.orchestrator.readings.byTask(task_id) };
  });
  app.get<{ Params: { id: string } }>('/api/plans/:id', async (req, reply) => plans.get(req.params.id) ?? reply.code(404).send({ error: 'not_found' }));
  app.get('/api/audit', async () => c.gate.audit());
  app.get('/api/log/export', async (_req, reply) => {
    reply.header('content-disposition', 'attachment; filename="gofind-log.json"');
    return exportLog({ telemetry: c.telemetry, plans, keys: c.keys });
  });
}
