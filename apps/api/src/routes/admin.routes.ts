import type { FastifyInstance } from 'fastify';
import { randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { AppError } from '../lib/errors';
import { safeEqual, sha256 } from '../lib/crypto';
import { checkLoginAttempt, clearAttempts, registerFailedAttempt } from '../services/login-attempt.service';

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 3;

export async function adminRoutes(app: FastifyInstance) {
  const authLimit = { config: { rateLimit: { max: env.AUTH_RATE_LIMIT_MAX, timeWindow: '1 minute' } } };

  // Etapa 1 — token estatico (.env)
  app.post('/admin/auth/token', authLimit, async (req) => {
    const { token } = z.object({ token: z.string().min(1).max(300) }).parse(req.body);
    const identifier = `admin:${req.ip}`;
    await checkLoginAttempt(identifier);
    if (!env.ADMIN_ACCESS_TOKEN || !safeEqual(token, env.ADMIN_ACCESS_TOKEN)) {
      const remaining = await registerFailedAttempt(identifier);
      if (remaining === 0) {
        throw new AppError(429, 'LOGIN_BLOCKED', 'Acesso bloqueado por tentativas incorretas.', {
          remainingAttempts: 0,
          blocked: true,
          secondsUntilUnblock: 60,
        });
      }
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Credencial inválida.', { remainingAttempts: remaining, blocked: false });
    }
    await clearAttempts(identifier);

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const row = await prisma.adminOtp.create({
      data: { codeHash: sha256(code), expiresAt: new Date(Date.now() + OTP_TTL_MS) },
    });
    if (env.APP_ENV === 'dev') {
      // dev: sem SMTP, o codigo vai para o log do servidor (a 2a etapa continua obrigatoria)
      app.log.warn(`[ADMIN OTP] codigo ${code} (valido por 5 min) para ${env.ADMIN_OTP_EMAIL || 'admin'}`);
    } else {
      // hml/prd: envio por e-mail (SMTP) — sem SMTP configurado nao ha como entregar o OTP
      throw new AppError(503, 'OTP_DELIVERY_UNAVAILABLE', 'Envio de OTP por e-mail ainda não configurado (SMTP).');
    }
    return { challengeId: row.id, otpRequired: true };
  });

  // Etapa 2 — OTP de 6 digitos (5 min, 3 tentativas)
  app.post('/admin/auth/otp', authLimit, async (req) => {
    const { challengeId, code } = z.object({ challengeId: z.string().min(1), code: z.string().length(6) }).parse(req.body);
    const row = await prisma.adminOtp.findUnique({ where: { id: challengeId } });
    if (!row || row.usedAt || row.expiresAt.getTime() < Date.now() || row.attempts >= OTP_MAX_ATTEMPTS) {
      throw new AppError(401, 'OTP_INVALID', 'Código inválido ou expirado. Recomece o acesso.');
    }
    if (!safeEqual(sha256(code), row.codeHash)) {
      await prisma.adminOtp.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
      throw new AppError(401, 'OTP_INVALID', 'Código incorreto.', { remainingAttempts: OTP_MAX_ATTEMPTS - row.attempts - 1 });
    }
    await prisma.adminOtp.update({ where: { id: row.id }, data: { usedAt: new Date() } });
    const token = app.jwt.sign(
      { kind: 'admin', tenantId: 'ADMIN', userId: randomUUID(), role: 'super-admin' },
      { expiresIn: '24h' },
    );
    return { token };
  });

  const admin = { preHandler: [app.authenticateAdmin] };

  app.get('/admin/stats', admin, async () => {
    const now = new Date();
    const [users, tenants, active, trial, expired, trips, tickets] = await Promise.all([
      prisma.user.count(),
      prisma.tenant.count(),
      prisma.tenant.count({ where: { status: 'ACTIVE' } }),
      prisma.tenant.count({ where: { status: 'TRIAL', trialEndsAt: { gt: now } } }),
      prisma.tenant.count({ where: { status: 'TRIAL', trialEndsAt: { lte: now } } }),
      prisma.trip.count(),
      prisma.supportTicket.count(),
    ]);
    return { users, tenants, activeSubscribers: active, inTrial: trial, trialExpired: expired, trips, supportTickets: tickets };
  });

  app.get('/admin/tenants', admin, async (req) => {
    const { q } = z.object({ q: z.string().max(100).optional() }).parse(req.query);
    const tenants = await prisma.tenant.findMany({
      where: q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }] } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { id: true, name: true, email: true, status: true, planCode: true, trialEndsAt: true, createdAt: true },
    });
    return { items: tenants };
  });
}
