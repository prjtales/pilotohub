import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { AppError } from '../../lib/errors';
import { AI_MODEL_CATALOG, GLOBAL, runAgent, toAgentView, updateAgent, updateAgentSchema } from '../../services/ai.service';

// Agentes de IA do produto (chave GLOBAL, gerida no painel admin). Chave write-only.
export async function adminAiRoutes(app: FastifyInstance) {
  const admin = { preHandler: [app.authenticateAdmin] };
  const idParam = z.object({ id: z.string().min(1) });

  app.get('/admin/ai-agents', admin, async () => ({
    items: (await prisma.aiAgent.findMany({ where: { tenantId: GLOBAL }, orderBy: { createdAt: 'asc' } })).map(toAgentView),
    catalog: AI_MODEL_CATALOG,
  }));

  app.put('/admin/ai-agents/:id', admin, async (req) => {
    const { id } = idParam.parse(req.params);
    const body = updateAgentSchema.parse(req.body);
    return toAgentView(await updateAgent(id, body, 'admin'));
  });

  app.post('/admin/ai-agents/:id/test', { ...admin, config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = idParam.parse(req.params);
    const agent = await prisma.aiAgent.findFirst({ where: { id, tenantId: GLOBAL } });
    if (!agent) throw new AppError(404, 'NOT_FOUND');
    await runAgent(agent.slug, 'Responda apenas: ok');
    return { ok: true };
  });
}
