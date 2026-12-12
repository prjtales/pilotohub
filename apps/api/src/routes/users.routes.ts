import type { FastifyInstance, FastifyRequest } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { AppError } from '../lib/errors';

const createSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(160),
  password: z.string().min(8).max(100),
});
const patchSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  password: z.string().min(8).max(100).optional(),
});

/**
 * Usuários extras de uma conta PJ. Existem só neste app (o Hub não os conhece),
 * entram com senha local e sempre pertencem ao tenant do titular que os criou.
 * Conta PF não tem usuários extras.
 */
async function requireCompanyOwner(req: FastifyRequest) {
  await req.server.authenticate(req, undefined as never);
  if (req.user.role !== 'OWNER') throw new AppError(403, 'FORBIDDEN', 'Apenas o titular da conta gerencia usuários.');
  const tenant = await prisma.tenant.findUnique({ where: { id: req.user.tenantId }, select: { accountType: true } });
  if (tenant?.accountType !== 'company') throw new AppError(403, 'NOT_COMPANY', 'Usuários adicionais estão disponíveis apenas para contas de empresa.');
}

const pub = { id: true, name: true, email: true, role: true, createdAt: true } as const;

export async function usersRoutes(app: FastifyInstance) {
  const guard = { preHandler: [requireCompanyOwner] };

  app.get('/users', guard, async (req) => {
    const items = await prisma.user.findMany({ where: { tenantId: req.user.tenantId }, select: pub, orderBy: [{ role: 'asc' }, { createdAt: 'asc' }] });
    return { items };
  });

  app.post('/users', guard, async (req, reply) => {
    const body = createSchema.parse(req.body);
    if (await prisma.user.findUnique({ where: { email: body.email } })) {
      throw new AppError(409, 'EMAIL_IN_USE', 'Este e-mail já está cadastrado.');
    }
    const user = await prisma.user.create({
      data: { tenantId: req.user.tenantId, name: body.name, email: body.email, passwordHash: await bcrypt.hash(body.password, 12), role: 'USER' },
      select: pub,
    });
    return reply.status(201).send(user);
  });

  app.patch<{ Params: { id: string } }>('/users/:id', guard, async (req) => {
    const body = patchSchema.parse(req.body);
    const target = await prisma.user.findFirst({ where: { id: req.params.id, tenantId: req.user.tenantId, role: 'USER' } });
    if (!target) throw new AppError(404, 'NOT_FOUND', 'Usuário não encontrado.');
    return prisma.user.update({
      where: { id: target.id },
      data: { name: body.name, passwordHash: body.password ? await bcrypt.hash(body.password, 12) : undefined },
      select: pub,
    });
  });

  app.delete<{ Params: { id: string } }>('/users/:id', guard, async (req, reply) => {
    const target = await prisma.user.findFirst({ where: { id: req.params.id, tenantId: req.user.tenantId, role: 'USER' } });
    if (!target) throw new AppError(404, 'NOT_FOUND', 'Usuário não encontrado.');
    await prisma.user.delete({ where: { id: target.id } });
    return reply.status(204).send();
  });
}
