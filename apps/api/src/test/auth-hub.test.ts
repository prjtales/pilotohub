import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma';
import { hubPost, makeApp, resetDb, signup } from './helpers';

let app: FastifyInstance;
beforeAll(async () => {
  await resetDb();
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('Fase 0/1 — saúde, auth e conta', () => {
  it('health responde com o ambiente', async () => {
    const r = await app.inject({ url: '/health' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ ok: true, env: 'dev' });
  });

  it('cadastra, entra em trial de 15 dias e cria categorias padrão', async () => {
    const u = await signup(app);
    const me = await app.inject({ url: '/auth/me', headers: u.auth });
    expect(me.statusCode).toBe(200);
    const j = me.json() as { access: { allowed: boolean; status: string; daysLeft: number } };
    expect(j.access.allowed).toBe(true);
    expect(j.access.status).toBe('TRIAL');
    expect(j.access.daysLeft).toBe(15);
    const cats = await app.inject({ url: '/categories', headers: u.auth });
    expect((cats.json() as { items: unknown[] }).items.length).toBeGreaterThanOrEqual(10);
  });

  it('rejeita e-mail duplicado, senha curta e CPF inválido', async () => {
    const u = await signup(app);
    const dup = await app.inject({ method: 'POST', url: '/auth/register', payload: { name: 'X Y', email: u.email, password: 'senha1234' } });
    expect(dup.statusCode).toBe(409);
    const weak = await app.inject({ method: 'POST', url: '/auth/register', payload: { name: 'X Y', email: 'a@b.com', password: '123' } });
    expect(weak.statusCode).toBe(400);
    const cpf = await app.inject({ method: 'POST', url: '/auth/register', payload: { name: 'X Y', email: 'c@d.com', password: 'senha1234', cpf: '111.111.111-11' } });
    expect(cpf.statusCode).toBe(400);
  });

  it('login ok, e bloqueia por 1 min na 3ª tentativa errada informando as restantes', async () => {
    const u = await signup(app, { password: 'senhaCerta1' });
    const ok = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: u.email, password: 'senhaCerta1' } });
    expect(ok.statusCode).toBe(200);

    const f1 = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: u.email, password: 'errada' } });
    expect(f1.statusCode).toBe(401);
    expect((f1.json() as { remainingAttempts: number }).remainingAttempts).toBe(2);
    const f2 = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: u.email, password: 'errada' } });
    expect((f2.json() as { remainingAttempts: number }).remainingAttempts).toBe(1);
    const f3 = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: u.email, password: 'errada' } });
    expect(f3.statusCode).toBe(429);
    expect((f3.json() as { blocked: boolean }).blocked).toBe(true);
    // mesmo com a senha certa, segue bloqueado
    const blocked = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: u.email, password: 'senhaCerta1' } });
    expect(blocked.statusCode).toBe(429);
    expect((blocked.json() as { secondsUntilUnblock: number }).secondsUntilUnblock).toBeGreaterThan(0);
  });

  it('rotas protegidas exigem token', async () => {
    expect((await app.inject({ url: '/vehicles' })).statusCode).toBe(401);
    expect((await app.inject({ url: '/account' })).statusCode).toBe(401);
  });

  it('e-mail e CPF não são editáveis; nome e telefone sim', async () => {
    const u = await signup(app);
    const r = await app.inject({ method: 'PATCH', url: '/account', headers: u.auth, payload: { name: 'Novo Nome', phone: '11999999999', email: 'hack@x.com', document: '123' } });
    expect(r.statusCode).toBe(200);
    const acc = (await app.inject({ url: '/account', headers: u.auth })).json() as { name: string; email: string; phone: string };
    expect(acc.name).toBe('Novo Nome');
    expect(acc.phone).toBe('11999999999');
    expect(acc.email).toBe(u.email);
  });

  it('troca de senha exige a senha atual', async () => {
    const u = await signup(app, { password: 'senhaAtual1' });
    const bad = await app.inject({ method: 'POST', url: '/account/password', headers: u.auth, payload: { currentPassword: 'x', newPassword: 'novaSenha123' } });
    expect(bad.statusCode).toBe(400);
    const ok = await app.inject({ method: 'POST', url: '/account/password', headers: u.auth, payload: { currentPassword: 'senhaAtual1', newPassword: 'novaSenha123' } });
    expect(ok.statusCode).toBe(200);
    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: u.email, password: 'novaSenha123' } });
    expect(login.statusCode).toBe(200);
  });

  it('assinatura: status, planos vazios (catálogo é do Hub) e suporte registra ticket', async () => {
    const u = await signup(app);
    const sub = (await app.inject({ url: '/subscription', headers: u.auth })).json() as { status: string; plans: unknown[]; plansSource: string; allowed: boolean };
    expect(sub.status).toBe('TRIAL');
    expect(sub.allowed).toBe(true);
    expect(sub.plans).toEqual([]);
    expect(sub.plansSource).toBe('unavailable');
    const t = await app.inject({ method: 'POST', url: '/support', headers: u.auth, payload: { subject: 'Ajuda com custo', message: 'Preciso de ajuda para configurar meu carro.' } });
    expect(t.statusCode).toBe(201);
    expect(await prisma.supportTicket.count({ where: { tenantId: u.tenantId } })).toBe(1);
  });

  it('sino: avisa para cadastrar o veículo e marca como lido', async () => {
    const u = await signup(app);
    const n = (await app.inject({ url: '/notifications', headers: u.auth })).json() as { items: { title: string }[]; unread: number };
    expect(n.items.some((i) => i.title === 'Cadastre seu veículo')).toBe(true);
    expect(n.unread).toBeGreaterThan(0);
    await app.inject({ method: 'POST', url: '/notifications/read-all', headers: u.auth });
    const n2 = (await app.inject({ url: '/notifications', headers: u.auth })).json() as { unread: number };
    expect(n2.unread).toBe(0);
  });
});

describe('Fase 1 — contrato Hub ↔ APP', () => {
  const base = { tenant_id: 'acc_hub_1', email: 'cliente.hub@teste.com', name: 'Cliente Hub', document: '12345678909', plan_code: 'pro', account_type: 'individual' };

  it('rejeita assinatura HMAC inválida ou ausente', async () => {
    const bad = await app.inject({ method: 'POST', url: '/internal/v1/provision', headers: { 'content-type': 'application/json', 'x-syntera-signature': 'sha256=deadbeef' }, payload: JSON.stringify({ event_id: 'e0', ...base }) });
    expect(bad.statusCode).toBe(401);
    const none = await app.inject({ method: 'POST', url: '/internal/v1/provision', headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ event_id: 'e0', ...base }) });
    expect(none.statusCode).toBe(401);
    const wrongKey = await hubPost(app, 'provision', { event_id: 'e0', ...base }, 'outra-chave');
    expect(wrongKey.statusCode).toBe(401);
  });

  it('provision cria o tenant com id do Hub e é idempotente por event_id', async () => {
    const r1 = await hubPost(app, 'provision', { event_id: 'evt-1', ...base });
    expect(r1.statusCode).toBe(201);
    const t = await prisma.tenant.findUnique({ where: { id: 'acc_hub_1' } });
    expect(t?.planCode).toBe('pro');
    expect(t?.status).toBe('TRIAL');
    const r2 = await hubPost(app, 'provision', { event_id: 'evt-1', ...base });
    expect(r2.statusCode).toBe(200);
    expect((r2.json() as { duplicado: boolean }).duplicado).toBe(true);
    expect(await prisma.tenant.count({ where: { id: 'acc_hub_1' } })).toBe(1);
    expect(await prisma.category.count({ where: { tenantId: 'acc_hub_1' } })).toBeGreaterThan(0);
  });

  it('status-changed: suspensão bloqueia o acesso (402) e reativação libera', async () => {
    const token = app.jwt.sign({ kind: 'user', tenantId: 'acc_hub_1', userId: (await prisma.user.findFirstOrThrow({ where: { tenantId: 'acc_hub_1' } })).id, role: 'OWNER' });
    const auth = { authorization: `Bearer ${token}` };
    expect((await app.inject({ url: '/vehicles', headers: auth })).statusCode).toBe(200);

    expect((await hubPost(app, 'status-changed', { event_id: 'evt-2', tenant_id: 'acc_hub_1', status: 'suspended' })).statusCode).toBe(200);
    const blocked = await app.inject({ url: '/vehicles', headers: auth });
    expect(blocked.statusCode).toBe(402);
    expect((blocked.json() as { error: string }).error).toBe('SUBSCRIPTION_REQUIRED');
    // conta/assinatura seguem acessíveis para o usuário ver o status
    expect((await app.inject({ url: '/subscription', headers: auth })).statusCode).toBe(200);

    expect((await hubPost(app, 'status-changed', { event_id: 'evt-3', tenant_id: 'acc_hub_1', status: 'active', plan_code: 'pro' })).statusCode).toBe(200);
    expect((await app.inject({ url: '/vehicles', headers: auth })).statusCode).toBe(200);
  });

  it('trial vencido sem assinatura bloqueia o acesso', async () => {
    const u = await signup(app);
    await prisma.tenant.update({ where: { id: u.tenantId }, data: { trialEndsAt: new Date(Date.now() - 86400000) } });
    const r = await app.inject({ url: '/vehicles', headers: u.auth });
    expect(r.statusCode).toBe(402);
    expect((r.json() as { reason: string }).reason).toBe('TRIAL_EXPIRED');
  });

  it('purge apaga TODOS os dados do tenant e não toca os de outro', async () => {
    const other = await signup(app);
    await app.inject({ method: 'POST', url: '/vehicles', headers: other.auth, payload: { name: 'Meu carro' } });
    const userId = (await prisma.user.findFirstOrThrow({ where: { tenantId: 'acc_hub_1' } })).id;
    const auth = { authorization: `Bearer ${app.jwt.sign({ kind: 'user', tenantId: 'acc_hub_1', userId, role: 'OWNER' })}` };
    await app.inject({ method: 'POST', url: '/vehicles', headers: auth, payload: { name: 'Carro do hub' } });

    expect((await hubPost(app, 'purge', { event_id: 'evt-4', tenant_id: 'acc_hub_1' })).statusCode).toBe(200);
    expect(await prisma.tenant.count({ where: { id: 'acc_hub_1' } })).toBe(0);
    expect(await prisma.vehicle.count({ where: { tenantId: 'acc_hub_1' } })).toBe(0);
    expect(await prisma.category.count({ where: { tenantId: 'acc_hub_1' } })).toBe(0);
    expect(await prisma.vehicle.count({ where: { tenantId: other.tenantId } })).toBe(1);
  });
});

describe('Admin — MFA em duas etapas', () => {
  it('token errado é recusado; token certo gera OTP; OTP errado/certo; admin não usa token de usuário', async () => {
    const bad = await app.inject({ method: 'POST', url: '/admin/auth/token', payload: { token: 'errado' } });
    expect(bad.statusCode).toBe(401);

    let code = '';
    const spy = (msg: unknown) => {
      const m = String(msg).match(/codigo (\d{6})/);
      if (m) code = m[1];
    };
    const orig = app.log.warn.bind(app.log);
    (app.log as { warn: unknown }).warn = (m: unknown) => {
      spy(m);
      return orig(m as string);
    };
    const step1 = await app.inject({ method: 'POST', url: '/admin/auth/token', payload: { token: 'test-admin-access-token' } });
    expect(step1.statusCode).toBe(200);
    const { challengeId } = step1.json() as { challengeId: string };
    expect(code).toMatch(/^\d{6}$/);

    // sem passar pela etapa 2 não há sessão
    expect((await app.inject({ url: '/admin/stats' })).statusCode).toBe(401);
    const wrong = await app.inject({ method: 'POST', url: '/admin/auth/otp', payload: { challengeId, code: code === '000000' ? '111111' : '000000' } });
    expect(wrong.statusCode).toBe(401);
    const good = await app.inject({ method: 'POST', url: '/admin/auth/otp', payload: { challengeId, code } });
    expect(good.statusCode).toBe(200);
    const { token } = good.json() as { token: string };
    const stats = await app.inject({ url: '/admin/stats', headers: { authorization: `Bearer ${token}` } });
    expect(stats.statusCode).toBe(200);
    expect((stats.json() as { tenants: number }).tenants).toBeGreaterThan(0);
    // OTP não pode ser reutilizado
    const again = await app.inject({ method: 'POST', url: '/admin/auth/otp', payload: { challengeId, code } });
    expect(again.statusCode).toBe(401);

    const user = await signup(app);
    expect((await app.inject({ url: '/admin/stats', headers: user.auth })).statusCode).toBe(401);
    // token admin também não acessa rotas de usuário
    expect((await app.inject({ url: '/vehicles', headers: { authorization: `Bearer ${token}` } })).statusCode).toBe(401);
  });
});
