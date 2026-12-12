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
  accountType: z.enum(['individual', 'company']).optional(), // só dev/hml; em prd o Hub informa
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(100),
});

const ssoSchema = z.object({
  code: z.string().min(1).max(2000),
  codeVerifier: z.string().min(43).max(128),
  redirectUri: z.string().url().max(500),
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
        data: { id: tenantId, name: body.name, email: body.email, document, accountType: body.accountType ?? 'individual', status: 'TRIAL', trialEndsAt: trialEnd() },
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
    // Em prd o titular (OWNER) entra só pelo SSO do Hub; a senha local é dos usuários extras da PJ.
    if (env.APP_ENV === 'prd' && user.role === 'OWNER') {
      throw new AppError(403, 'USE_SSO', 'Titulares da conta entram pelo SynteraHub.');
    }
    await clearAttempts(identifier);
    const token = app.jwt.sign(
      { kind: 'user', tenantId: user.tenantId, userId: user.id, role: user.role },
      { expiresIn: env.JWT_EXPIRES_IN },
    );
    return reply.send({ token, user: { id: user.id, name: user.name, email: user.email }, tenantId: user.tenantId });
  });

  // Informa à tela de login quais formas de entrada existem neste ambiente.
  app.get('/auth/config', async () => ({
    ssoEnabled: !!env.HUB_OIDC_ISSUER,
    ownerLocalLogin: env.APP_ENV !== 'prd',
    signup: env.ALLOW_LOCAL_SIGNUP,
    portalUrl: env.HUB_PORTAL_URL || null,
  }));

  // SSO: o front troca o `code` (+ code_verifier PKCE) aqui. O PilotoHub nunca vê a senha do titular.
  app.post('/auth/sso/exchange', authLimit, async (req, reply) => {
    if (!env.HUB_OIDC_ISSUER) throw new AppError(503, 'SSO_DISABLED', 'Login pelo SynteraHub não configurado.');
    const body = ssoSchema.parse(req.body);
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code: body.code,
      code_verifier: body.codeVerifier,
      redirect_uri: body.redirectUri,
      client_id: env.HUB_OIDC_CLIENT_ID,
      ...(env.HUB_OIDC_CLIENT_SECRET ? { client_secret: env.HUB_OIDC_CLIENT_SECRET } : {}),
    });
    let sub: string | undefined;
    try {
      const tr = await fetch(`${env.HUB_OIDC_ISSUER}/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: form,
      });
      const tok = (await tr.json()) as { access_token?: string };
      if (!tr.ok || !tok.access_token) throw new Error('token');
      const ur = await fetch(`${env.HUB_OIDC_ISSUER}/userinfo`, { headers: { authorization: `Bearer ${tok.access_token}` } });
      sub = ((await ur.json()) as { sub?: string }).sub;
      if (!ur.ok || !sub) throw new Error('userinfo');
    } catch {
      throw new AppError(401, 'SSO_FAILED', 'Não foi possível validar o login no SynteraHub.');
    }
    // sub = Account.id do Hub = tenantId deste app; o titular é o OWNER do tenant.
    const user = await prisma.user.findFirst({ where: { tenantId: sub, role: 'OWNER' } });
    if (!user) throw new AppError(403, 'NOT_PROVISIONED', 'Sua conta ainda não foi liberada neste app. Contrate o PilotoHub pelo SynteraHub.');
    const token = app.jwt.sign({ kind: 'user', tenantId: user.tenantId, userId: user.id, role: user.role }, { expiresIn: env.JWT_EXPIRES_IN });
    return reply.send({ token, user: { id: user.id, name: user.name, email: user.email }, tenantId: user.tenantId });
  });

  app.get('/auth/me', { preHandler: [app.authenticate] }, async (req) => {
    const user = await prisma.user.findFirst({ where: { id: req.user.userId, tenantId: req.user.tenantId } });
    if (!user) throw new AppError(401, 'UNAUTHORIZED', 'Sessão inválida.');
    const access = await getAccess(user.tenantId);
    const tenant = await prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { accountType: true } });
    return {
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      accountType: tenant?.accountType ?? 'individual',
      tenantId: user.tenantId,
      access: { allowed: access.allowed, status: access.status, reason: access.reason, daysLeft: access.daysLeft },
    };
  });
}
