import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { crc16 } from '@pilotohub/shared';
import { prisma } from '../lib/prisma';
import { makeApp, resetDb, signup } from './helpers';

let app: FastifyInstance;
beforeAll(async () => {
  await resetDb();
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

type Auth = { authorization: string };
const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, auth?: Auth, payload?: unknown) =>
  app.inject({ method, url, headers: auth, payload: payload as object });

describe('Clientes, corridas particulares e faturas com Pix', () => {
  let a: Awaited<ReturnType<typeof signup>>;
  let b: Awaited<ReturnType<typeof signup>>;
  let customerId: string;
  const tripIds: string[] = [];
  let invoiceId: string;
  let token: string;

  beforeAll(async () => {
    a = await signup(app);
    b = await signup(app);
  });

  it('cadastra cliente, valida CPF e isola por tenant', async () => {
    expect((await call('POST', '/customers', a.auth, { name: 'Maria', document: '111.111.111-11' })).statusCode).toBe(400);
    const r = await call('POST', '/customers', a.auth, { name: 'Maria Souza', phone: '11999990000', document: '529.982.247-25' });
    expect(r.statusCode).toBe(201);
    customerId = (r.json() as { id: string }).id;
    expect(((await call('GET', '/customers', a.auth)).json() as { items: unknown[] }).items).toHaveLength(1);
    expect(((await call('GET', '/customers', b.auth)).json() as { items: unknown[] }).items).toHaveLength(0);
    expect((await call('PUT', `/customers/${customerId}`, b.auth, { name: 'Invasor' })).statusCode).toBe(404);
  });

  it('só vincula cliente a corrida PARTICULAR do próprio tenant', async () => {
    const base = { km: 10, minutes: 20, startedAt: new Date().toISOString() };
    expect((await call('POST', '/trips', a.auth, { ...base, app: 'UBER', amount: 20, customerId })).statusCode).toBe(400);
    expect((await call('POST', '/trips', b.auth, { ...base, app: 'PARTICULAR', amount: 20, customerId })).statusCode).toBe(404);
    for (const amount of [40, 25.5]) {
      const r = await call('POST', '/trips', a.auth, { ...base, app: 'PARTICULAR', amount, customerId });
      expect(r.statusCode).toBe(201);
      tripIds.push((r.json() as { id: string }).id);
    }
    const list = (await call('GET', '/customers', a.auth)).json() as { items: { pending: { count: number; amount: number } }[] };
    expect(list.items[0].pending).toEqual({ count: 2, amount: 65.5 });
  });

  it('exige chave Pix antes de emitir fatura', async () => {
    const r = await call('POST', '/invoices', a.auth, { customerId, tripIds });
    expect(r.statusCode).toBe(400);
    expect((r.json() as { error: string }).error).toBe('PIX_NOT_CONFIGURED');
    const ok = await call('PUT', '/pix-settings', a.auth, { pixKey: 'maria@exemplo.com', pixHolderName: 'Joao Motorista', pixCity: 'Sao Paulo' });
    expect(ok.statusCode).toBe(200);
  });

  it('emite fatura com total e Pix válido; corridas ficam travadas', async () => {
    const r = await call('POST', '/invoices', a.auth, { customerId, tripIds });
    expect(r.statusCode).toBe(201);
    const inv = r.json() as { id: string; number: number; total: number; publicToken: string; pixPayload: string };
    invoiceId = inv.id;
    token = inv.publicToken;
    expect(inv.number).toBe(1);
    expect(inv.total).toBe(65.5);
    expect(inv.pixPayload).toContain('540565.50');
    expect(inv.pixPayload).toContain('0508PH000001');
    expect(inv.pixPayload.slice(-4)).toBe(crc16(inv.pixPayload.slice(0, -4)));
    // não fatura duas vezes a mesma corrida, nem apaga corrida faturada
    expect((await call('POST', '/invoices', a.auth, { customerId, tripIds })).statusCode).toBe(400);
    expect((await call('DELETE', `/trips/${tripIds[0]}`, a.auth)).statusCode).toBe(409);
    // outro tenant não enxerga
    expect((await call('GET', `/invoices/${invoiceId}`, b.auth)).statusCode).toBe(404);
  });

  it('página pública mostra a fatura e o Pix sem expor dados internos', async () => {
    const r = await call('GET', `/public/invoices/${token}`);
    expect(r.statusCode).toBe(200);
    const body = r.json() as Record<string, unknown>;
    expect(body.total).toBe(65.5);
    expect(body.customer).toBe('Maria Souza');
    expect(body.pixPayload).toBeTruthy();
    expect(JSON.stringify(body)).not.toMatch(/tenantId|"pixKey"|"email"|"phone"/);
    expect((await call('GET', '/public/invoices/token-inexistente-0000000000')).statusCode).toBe(404);
  });

  it('marca como paga (some o Pix) e não permite cancelar paga', async () => {
    expect((await call('POST', `/invoices/${invoiceId}/pay`, a.auth)).statusCode).toBe(200);
    const pub = (await call('GET', `/public/invoices/${token}`)).json() as { status: string; pixPayload: string | null };
    expect(pub.status).toBe('PAID');
    expect(pub.pixPayload).toBeNull();
    expect((await call('POST', `/invoices/${invoiceId}/cancel`, a.auth)).statusCode).toBe(409);
  });

  it('cancelar libera as corridas para nova fatura; cliente com histórico só é arquivado', async () => {
    const t = (await call('POST', '/trips', a.auth, { app: 'PARTICULAR', amount: 30, km: 5, minutes: 10, startedAt: new Date().toISOString(), customerId })).json() as { id: string };
    const inv = (await call('POST', '/invoices', a.auth, { customerId, tripIds: [t.id] })).json() as { id: string; number: number };
    expect(inv.number).toBe(2);
    expect((await call('POST', `/invoices/${inv.id}/cancel`, a.auth)).statusCode).toBe(200);
    expect((await call('POST', '/invoices', a.auth, { customerId, tripIds: [t.id] })).statusCode).toBe(201);
    const del = (await call('DELETE', `/customers/${customerId}`, a.auth)).json() as { archived: boolean };
    expect(del.archived).toBe(true);
    expect(((await call('GET', '/customers', a.auth)).json() as { items: unknown[] }).items).toHaveLength(0);
  });
});
