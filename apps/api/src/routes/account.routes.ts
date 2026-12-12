import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { AppError } from '../lib/errors';
import { getAccess } from '../services/entitlement.service';
import { syncSystemNotifications } from '../services/notification.service';

const patchSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(30).optional(),
});
const passwordSchema = z.object({
  currentPassword: z.string().min(1).max(100),
  newPassword: z.string().min(8).max(100),
});
const supportSchema = z.object({
  subject: z.string().trim().min(3).max(150),
  message: z.string().trim().min(10).max(4000),
});

export async function accountRoutes(app: FastifyInstance) {
  const auth = { preHandler: [app.authenticate] };

  // E-mail e CPF NUNCA são editáveis (identificadores da conta e do gateway).
  app.get('/account', auth, async (req) => {
    const user = await prisma.user.findFirst({ where: { id: req.user.userId, tenantId: req.user.tenantId } });
    if (!user) throw new AppError(404, 'NOT_FOUND');
    return { name: user.name, email: user.email, phone: user.phone, document: user.document, hasPassword: !!user.passwordHash };
  });

  app.patch('/account', auth, async (req) => {
    const body = patchSchema.parse(req.body);
    // schema ignora email/document de proposito: nao existem no patchSchema
    const user = await prisma.user.update({
      where: { id: req.user.userId },
      data: { name: body.name, phone: body.phone },
    });
    return { name: user.name, email: user.email, phone: user.phone, document: user.document };
  });

  app.post('/account/password', auth, async (req, reply) => {
    const body = passwordSchema.parse(req.body);
    const user = await prisma.user.findFirst({ where: { id: req.user.userId, tenantId: req.user.tenantId } });
    if (!user?.passwordHash || !(await bcrypt.compare(body.currentPassword, user.passwordHash))) {
      throw new AppError(400, 'INVALID_PASSWORD', 'Senha atual incorreta.');
    }
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(body.newPassword, 12) } });
    return reply.send({ ok: true });
  });

  // Assinatura: status -> planos -> (selo no front) -> dados da conta
  app.get('/subscription', auth, async (req) => {
    if (req.user.role !== 'OWNER') throw new AppError(403, 'FORBIDDEN', 'Apenas o titular da conta vê a assinatura.');
    const tenant = await prisma.tenant.findUnique({ where: { id: req.user.tenantId } });
    if (!tenant) throw new AppError(404, 'NOT_FOUND');
    const access = await getAccess(tenant.id);
    return {
      status: tenant.status,
      active: tenant.status === 'ACTIVE',
      allowed: access.allowed,
      reason: access.reason ?? null,
      planCode: tenant.planCode,
      trialEndsAt: tenant.trialEndsAt,
      daysLeft: access.daysLeft,
      nextDueDate: tenant.currentPeriodEnd,
      // Planos e precos sao do catalogo do Hub (⚠ contrato a confirmar): nunca definidos aqui.
      plans: [] as unknown[],
      plansSource: env.HUB_API_URL ? 'hub' : 'unavailable',
      portalUrl: env.HUB_PORTAL_URL || null,
    };
  });

  app.post('/support', auth, async (req, reply) => {
    const body = supportSchema.parse(req.body);
    const user = await prisma.user.findFirst({ where: { id: req.user.userId, tenantId: req.user.tenantId } });
    if (!user) throw new AppError(404, 'NOT_FOUND');
    await prisma.supportTicket.create({
      data: { tenantId: user.tenantId, userName: user.name, userEmail: user.email, subject: body.subject, message: body.message },
    });
    // envio de e-mail para SUPPORT_EMAIL: a ligar quando o SMTP estiver configurado
    return reply.status(201).send({ ok: true });
  });

  app.get('/notifications', auth, async (req) => {
    await syncSystemNotifications(req.user.tenantId);
    const items = await prisma.notification.findMany({
      where: { tenantId: req.user.tenantId },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    return { items, unread: items.filter((n) => !n.readAt).length };
  });

  app.post('/notifications/read-all', auth, async (req) => {
    await prisma.notification.updateMany({ where: { tenantId: req.user.tenantId, readAt: null }, data: { readAt: new Date() } });
    return { ok: true };
  });
}
