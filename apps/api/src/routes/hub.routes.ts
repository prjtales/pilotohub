import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { seedTenantDefaults, purgeTenant, trialEnd } from '../services/tenant.service';
import { clearEntitlementCache } from '../services/entitlement.service';

declare module 'fastify' {
  interface FastifyRequest {
    rawBody?: Buffer;
  }
}

function secretFor(apiKey: string): string {
  // secret do HMAC = sha256(chave crua); o Hub guarda so o hash da chave
  return createHash('sha256').update(apiKey).digest('hex');
}

export function assinaturaValida(rawBody: Buffer, header?: string): boolean {
  if (!header?.startsWith('sha256=')) return false;
  const recebido = header.slice(7);
  // grace period de 24h na rotacao: aceita chave atual e anterior
  const keys = [env.HUB_API_KEY, env.HUB_API_KEY_PREVIOUS].filter(Boolean);
  return keys.some((k) => {
    const esperado = createHmac('sha256', secretFor(k)).update(rawBody).digest('hex');
    return recebido.length === esperado.length && timingSafeEqual(Buffer.from(recebido), Buffer.from(esperado));
  });
}

async function hubGuard(req: FastifyRequest, reply: FastifyReply) {
  if (!req.rawBody || !assinaturaValida(req.rawBody, req.headers['x-syntera-signature'] as string | undefined)) {
    return reply.status(401).send({ error: 'INVALID_SIGNATURE' });
  }
}

const provisionSchema = z.object({
  event_id: z.string().min(1),
  tenant_id: z.string().min(1),
  account_type: z.string().optional(),
  email: z.string().email(),
  name: z.string().min(1),
  document: z.string().optional().nullable(),
  plan_code: z.string().optional().nullable(),
  trial_ends_at: z.string().optional().nullable(),
});

const statusSchema = z.object({
  event_id: z.string().min(1),
  tenant_id: z.string().min(1),
  status: z.string().min(1), // active | trialing | suspended | canceled
  plan_code: z.string().optional().nullable(),
  current_period_end: z.string().optional().nullable(),
});

const purgeSchema = z.object({ event_id: z.string().min(1), tenant_id: z.string().min(1) });

const STATUS_MAP: Record<string, 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'CANCELED'> = {
  active: 'ACTIVE',
  trialing: 'TRIAL',
  trial: 'TRIAL',
  suspended: 'SUSPENDED',
  past_due: 'SUSPENDED',
  canceled: 'CANCELED',
  cancelled: 'CANCELED',
};

/** Retorna true se o evento ja foi processado (idempotencia por event_id). */
async function jaProcessado(eventId: string): Promise<boolean> {
  return !!(await prisma.hubEvent.findUnique({ where: { eventId } }));
}

export async function hubRoutes(app: FastifyInstance) {
  // Escopo proprio: guarda o corpo cru para validar o HMAC.
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, body, done) => {
    req.rawBody = body as Buffer;
    try {
      done(null, (body as Buffer).length ? JSON.parse((body as Buffer).toString('utf8')) : {});
    } catch (e) {
      done(e as Error, undefined);
    }
  });

  app.post('/internal/v1/provision', { preHandler: [hubGuard] }, async (req, reply) => {
    const b = provisionSchema.parse(req.body);
    if (await jaProcessado(b.event_id)) return reply.send({ ok: true, duplicado: true });

    const existingTenant = await prisma.tenant.findUnique({ where: { id: b.tenant_id } });
    await prisma.$transaction(async (tx) => {
      const document = b.document ? b.document.replace(/\D/g, '') : null;
      await tx.tenant.upsert({
        where: { id: b.tenant_id },
        create: {
          id: b.tenant_id,
          name: b.name,
          email: b.email,
          accountType: b.account_type ?? 'individual',
          document,
          planCode: b.plan_code ?? null,
          status: 'TRIAL',
          trialEndsAt: b.trial_ends_at ? new Date(b.trial_ends_at) : trialEnd(),
        },
        update: { name: b.name, email: b.email, planCode: b.plan_code ?? undefined },
      });
      const user = await tx.user.findUnique({ where: { email: b.email.toLowerCase() } });
      if (!user) {
        // sem senha: o acesso e feito via SSO do Hub
        await tx.user.create({
          data: { tenantId: b.tenant_id, name: b.name, email: b.email.toLowerCase(), document, role: 'OWNER' },
        });
      }
      await seedTenantDefaults(tx, b.tenant_id);
      await tx.hubEvent.create({ data: { eventId: b.event_id, type: 'provision' } });
    });
    clearEntitlementCache(b.tenant_id);
    return reply.status(existingTenant ? 200 : 201).send({ ok: true });
  });

  app.post('/internal/v1/status-changed', { preHandler: [hubGuard] }, async (req, reply) => {
    const b = statusSchema.parse(req.body);
    if (await jaProcessado(b.event_id)) return reply.send({ ok: true, duplicado: true });
    const status = STATUS_MAP[b.status.toLowerCase()];
    if (!status) return reply.status(400).send({ error: 'INVALID_STATUS' });
    await prisma.$transaction(async (tx) => {
      await tx.tenant.updateMany({
        where: { id: b.tenant_id },
        data: {
          status,
          planCode: b.plan_code ?? undefined,
          currentPeriodEnd: b.current_period_end ? new Date(b.current_period_end) : undefined,
        },
      });
      await tx.hubEvent.create({ data: { eventId: b.event_id, type: 'status-changed' } });
    });
    clearEntitlementCache(b.tenant_id);
    return reply.send({ ok: true });
  });

  app.post('/internal/v1/purge', { preHandler: [hubGuard] }, async (req, reply) => {
    const b = purgeSchema.parse(req.body);
    if (await jaProcessado(b.event_id)) return reply.send({ ok: true, duplicado: true });
    await purgeTenant(b.tenant_id);
    await prisma.hubEvent.create({ data: { eventId: b.event_id, type: 'purge' } });
    clearEntitlementCache(b.tenant_id);
    return reply.send({ ok: true });
  });
}
