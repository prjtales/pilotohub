import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma';
import { hubPost, makeApp, resetDb, signup } from './helpers';

let app: FastifyInstance;
beforeAll(async () => {
  await resetDb();
  app = await makeApp();
});
afterEach(() => vi.unstubAllGlobals());
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

const post = (url: string, headers: Record<string, string>, payload?: unknown) => app.inject({ method: 'POST', url, headers, payload: payload as never });

describe('Usuários extras da conta PJ', () => {
  it('conta PF não tem usuários extras', async () => {
    const pf = await signup(app);
    expect((await post('/users', pf.auth, { name: 'Ana Souza', email: 'ana@x.com', password: 'senha1234' })).statusCode).toBe(403);
    expect((await app.inject({ url: '/users', headers: pf.auth })).statusCode).toBe(403);
  });

  it('titular PJ cria usuário, que entra por senha local e não vê assinatura nem gerencia usuários', async () => {
    const pj = await signup(app, { accountType: 'company' });
    const created = await post('/users', pj.auth, { name: 'Bruno Lima', email: 'bruno@empresa.com', password: 'senha1234' });
    expect(created.statusCode).toBe(201);
    expect(created.json()).not.toHaveProperty('passwordHash');

    const login = await post('/auth/login', {}, { email: 'bruno@empresa.com', password: 'senha1234' });
    expect(login.statusCode).toBe(200);
    const { token, tenantId } = login.json() as { token: string; tenantId: string };
    expect(tenantId).toBe(pj.tenantId);
    const auth = { authorization: `Bearer ${token}` };

    expect((await app.inject({ url: '/auth/me', headers: auth })).json()).toMatchObject({ user: { role: 'USER' }, accountType: 'company' });
    expect((await app.inject({ url: '/subscription', headers: auth })).statusCode).toBe(403);
    expect((await post('/users', auth, { name: 'Carla Dias', email: 'carla@empresa.com', password: 'senha1234' })).statusCode).toBe(403);
  });

  it('e-mail duplicado é recusado e a lista traz só o próprio tenant', async () => {
    const pj = await signup(app, { accountType: 'company' });
    await post('/users', pj.auth, { name: 'Dani Reis', email: 'dani@empresa.com', password: 'senha1234' });
    expect((await post('/users', pj.auth, { name: 'Dani Reis', email: 'dani@empresa.com', password: 'senha1234' })).statusCode).toBe(409);
    const items = ((await app.inject({ url: '/users', headers: pj.auth })).json() as { items: { email: string }[] }).items;
    expect(items.map((i) => i.email)).toEqual(expect.arrayContaining([pj.email, 'dani@empresa.com']));
    expect(items.some((i) => i.email === 'bruno@empresa.com')).toBe(false);
  });

  it('um titular não edita nem remove usuário de outro tenant; remover revoga o login', async () => {
    const a = await signup(app, { accountType: 'company' });
    const b = await signup(app, { accountType: 'company' });
    const u = (await post('/users', a.auth, { name: 'Eva Melo', email: 'eva@empresa.com', password: 'senha1234' })).json() as { id: string };
    expect((await app.inject({ method: 'DELETE', url: `/users/${u.id}`, headers: b.auth })).statusCode).toBe(404);
    expect((await app.inject({ method: 'PATCH', url: `/users/${u.id}`, headers: b.auth, payload: { name: 'Hack' } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/users/${u.id}`, headers: a.auth })).statusCode).toBe(204);
    expect((await post('/auth/login', {}, { email: 'eva@empresa.com', password: 'senha1234' })).statusCode).toBe(401);
  });

  it('titular não é removível por /users', async () => {
    const pj = await signup(app, { accountType: 'company' });
    const owner = await prisma.user.findFirstOrThrow({ where: { tenantId: pj.tenantId, role: 'OWNER' } });
    expect((await app.inject({ method: 'DELETE', url: `/users/${owner.id}`, headers: pj.auth })).statusCode).toBe(404);
  });
});

describe('SSO do titular pelo Hub', () => {
  const stubHub = (sub: string | null) =>
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/token')) return sub ? new Response(JSON.stringify({ access_token: 'at' }), { status: 200 }) : new Response('{}', { status: 400 });
      return new Response(JSON.stringify({ sub }), { status: 200 });
    }));
  const exchange = () => post('/auth/sso/exchange', {}, { code: 'abc', codeVerifier: 'v'.repeat(50), redirectUri: 'http://localhost:3250/sso/callback' });

  it('config informa SSO ativo e login local do titular liberado em dev', async () => {
    const r = await app.inject({ url: '/auth/config' });
    expect(r.json()).toMatchObject({ ssoEnabled: true, ownerLocalLogin: true });
  });

  it('titular provisionado pelo Hub (sem senha) entra pelo SSO, e não por senha', async () => {
    await hubPost(app, 'provision', { event_id: 'sso-1', tenant_id: 'acc_sso_1', account_type: 'company', email: 'dono@empresa.com', name: 'Dono', plan_code: 'pro' });
    expect((await post('/auth/login', {}, { email: 'dono@empresa.com', password: 'qualquer123' })).statusCode).toBe(401);

    stubHub('acc_sso_1');
    const r = await exchange();
    expect(r.statusCode).toBe(200);
    const { token, tenantId } = r.json() as { token: string; tenantId: string };
    expect(tenantId).toBe('acc_sso_1');
    const me = await app.inject({ url: '/auth/me', headers: { authorization: `Bearer ${token}` } });
    expect(me.json()).toMatchObject({ user: { role: 'OWNER' }, accountType: 'company' });
  });

  it('conta do Hub ainda sem provision → 403 NOT_PROVISIONED', async () => {
    stubHub('acc_inexistente');
    const r = await exchange();
    expect(r.statusCode).toBe(403);
    expect(r.json()).toMatchObject({ error: 'NOT_PROVISIONED' });
  });

  it('code inválido no Hub → 401 SSO_FAILED', async () => {
    stubHub(null);
    const r = await exchange();
    expect(r.statusCode).toBe(401);
    expect(r.json()).toMatchObject({ error: 'SSO_FAILED' });
  });

  it('exige PKCE: verifier curto é recusado', async () => {
    const r = await post('/auth/sso/exchange', {}, { code: 'abc', codeVerifier: 'curto', redirectUri: 'http://localhost:3250/sso/callback' });
    expect(r.statusCode).toBe(400);
  });
});
