import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { isValidCpf, onlyDigits } from '@pilotohub/shared';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { AppError } from '../lib/errors';
import { checkLoginAttempt, clearAttempts, registerFailedAttempt } from '../services/login-attempt.service';
import { seedTenantDefaults, trialEnd } from '../services/tenant.service';
import { getAccess } from '../services/entitlement.service';

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(160),
  password: z.string().min(8).max(100),
  cpf: z.string().optional(),
  phone: z.string().max(30).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(100),
});

export async function authRoutes(app: FastifyInstance) {
  const authLimit = { config: { rateLimit: { max: env.AUTH_RATE_LIMIT_MAX, timeWindow: '1 minute' } } };

  // Cadastro local — somente dev/hml. Em prd as contas nascem pelo Hub (provision).
  app.post('/auth/register', authLimit, async (req, reply) => {
    if (!env.ALLOW_LOCAL_SIGNUP) throw new AppError(403, 'SIGNUP_DISABLED', 'Cadastro disponível apenas pelo SynteraHub.');
    const body = registerSchema.parse(req.body);
    let document: string | undefined;
    if (body.cpf) {
      if (!isValidCpf(body.cpf)) throw new AppError(400, 'INVALID_CPF', 'CPF inválido.');
      document = onlyDigits(body.cpf);
    }
    if (await prisma.user.findUnique({ where: { email: body.email } })) {
      throw new AppError(409, 'EMAIL_IN_USE', 'Este e-mail já está cadastrado.');
    }
    const tenantId = `loc_${randomUUID()}`;
    const passwordHash = await bcrypt.hash(body.password, 12);
    const user = await prisma.$transaction(async (tx) => {
      await tx.tenant.create({
        data: { id: tenantId, name: body.name, email: body.email, document, status: 'TRIAL', trialEndsAt: trialEnd() },
      });
      const u = await tx.user.create({
        data: { tenantId, name: body.name, email: body.email, phone: body.phone, document, passwordHash, role: 'OWNER' },
      });
      await seedTenantDefaults(tx, tenantId);
      return u;
    });
    const token = app.jwt.sign(
      { kind: 'user', tenantId, userId: user.id, role: 'OWNER' },
      { expiresIn: env.JWT_EXPIRES_IN },
    );
    return reply.status(201).send({ token, user: { id: user.id, name: user.name, email: user.email }, tenantId });
  });

  app.post('/auth/login', authLimit, async (req, reply) => {
    const body = loginSchema.parse(req.body);
    const identifier = `user:${body.email}`;
    await checkLoginAttempt(identifier);

    const user = await prisma.user.findUnique({ where: { email: body.email } });
    const ok = user?.passwordHash ? await bcrypt.compare(body.password, user.passwordHash) : false;
    if (!user || !ok) {
      const remaining = await registerFailedAttempt(identifier);
      if (remaining === 0) {
        throw new AppError(429, 'LOGIN_BLOCKED', 'Acesso bloqueado por tentativas incorretas.', {
          remainingAttempts: 0,
          blocked: true,
          secondsUntilUnblock: 60,
        });
      }
      throw new AppError(401, 'INVALID_CREDENTIALS', 'E-mail ou senha inválidos.', {
        remainingAttempts: remaining,
        blocked: false,
      });
    }
    await clearAttempts(identifier);
    const token = app.jwt.sign(
      { kind: 'user', tenantId: user.tenantId, userId: user.id, role: user.role },
      { expiresIn: env.JWT_EXPIRES_IN },
    );
    return reply.send({ token, user: { id: user.id, name: user.name, email: user.email }, tenantId: user.tenantId });
  });

  app.get('/auth/me', { preHandler: [app.authenticate] }, async (req) => {
    const user = await prisma.user.findFirst({ where: { id: req.user.userId, tenantId: req.user.tenantId } });
    if (!user) throw new AppError(401, 'UNAUTHORIZED', 'Sessão inválida.');
    const access = await getAccess(user.tenantId);
    return {
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      tenantId: user.tenantId,
      access: { allowed: access.allowed, status: access.status, reason: access.reason, daysLeft: access.daysLeft },
    };
  });
}
