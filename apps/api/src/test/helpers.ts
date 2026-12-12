import type { FastifyInstance } from 'fastify';
import { createHash, createHmac } from 'node:crypto';
import { buildApp } from '../app';
import { prisma } from '../lib/prisma';
import { ensureAssumptions } from '../services/cost.service';
import { ensureDefaultAgents } from '../services/ai.service';

export async function resetDb() {
  const tables = [
    'Transaction', 'Category', 'Invoice', 'Customer', 'Trip', 'Shift', 'Goal', 'FuelEntry', 'MaintenanceEntry', 'FixedCost',
    'VehicleCostProfile', 'Vehicle', 'CopilotSettings', 'Notification', 'SupportTicket', 'ImportJob',
    'User', 'Tenant', 'LoginAttempt', 'HubEvent', 'AdminOtp', 'AuditLog',
  ];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`);
  await prisma.aiAgent.deleteMany({});
}

export async function makeApp(): Promise<FastifyInstance> {
  const app = await buildApp();
  await ensureDefaultAgents();
  await ensureAssumptions();
  await app.ready();
  return app;
}

let n = 0;
export async function signup(app: FastifyInstance, over: Partial<{ email: string; name: string; password: string; accountType: 'individual' | 'company' }> = {}) {
  n++;
  const email = over.email ?? `motorista${n}-${Date.now()}@teste.com`;
  const res = await app.inject({
    method: 'POST',
    url: '/auth/register',
    payload: { name: over.name ?? 'Motorista Teste', email, password: over.password ?? 'senha1234', accountType: over.accountType },
  });
  if (res.statusCode !== 201) throw new Error(`signup falhou: ${res.statusCode} ${res.body}`);
  const body = res.json() as { token: string; tenantId: string };
  return { email, token: body.token, tenantId: body.tenantId, auth: { authorization: `Bearer ${body.token}` } };
}

export function hubSignature(body: unknown, apiKey = 'test-hub-api-key') {
  const raw = JSON.stringify(body);
  const secret = createHash('sha256').update(apiKey).digest('hex');
  return { raw, header: `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}` };
}

export async function hubPost(app: FastifyInstance, path: string, body: unknown, apiKey?: string) {
  const { raw, header } = hubSignature(body, apiKey);
  return app.inject({
    method: 'POST',
    url: `/internal/v1/${path}`,
    headers: { 'content-type': 'application/json', 'x-syntera-signature': header },
    payload: raw,
  });
}
