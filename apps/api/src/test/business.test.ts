import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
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
const post = (url: string, auth: Auth, payload: unknown) => app.inject({ method: 'POST', url, headers: auth, payload: payload as object });
const get = (url: string, auth: Auth) => app.inject({ method: 'GET', url, headers: auth });

describe('Fase 2/3 — veículo, custo por km (premissas) e métricas', () => {
  let a: Awaited<ReturnType<typeof signup>>;
  let vehicleId: string;

  beforeAll(async () => {
    a = await signup(app);
  });

  it('cadastra veículo e gera sugestão de custo por km pelas premissas (sem IA, sem gravar)', async () => {
    const v = await post('/vehicles', a.auth, { name: 'Onix', brand: 'Chevrolet', model: 'Onix', year: 2020, category: 'HATCH', fuelType: 'FLEX', ownership: 'PROPRIO', fuelPrice: 6, monthlyKm: 4000, odometer: 50000 });
    expect(v.statusCode).toBe(201);
    vehicleId = (v.json() as { id: string }).id;

    const s = await post(`/vehicles/${vehicleId}/cost-suggestion`, a.auth, {});
    expect(s.statusCode).toBe(200);
    const j = s.json() as { origin: string; fuelPerKm: number; maintenancePerKm: number; fixedPerKm: number; depreciationPerKm: number; totalPerKm: number };
    expect(j.origin).toBe('ASSUMPTION');
    expect(j.fuelPerKm).toBeCloseTo(6 / 10.5, 3);
    expect(j.maintenancePerKm).toBeCloseTo(0.17, 4);
    expect(j.fixedPerKm).toBeCloseTo((350 + 120) / 4000, 4);
    expect(j.depreciationPerKm).toBeCloseTo(0.15, 4);
    expect(j.totalPerKm).toBeCloseTo(1.0089, 3);
    // sugestão não grava nada
    expect((await get(`/vehicles/${vehicleId}/cost-profile`, a.auth)).json()).toEqual({ profile: null });

    // o motorista confirma → vira o custo/km ativo
    const c = await post(`/vehicles/${vehicleId}/cost-profile`, a.auth, { fuelPerKm: j.fuelPerKm, maintenancePerKm: j.maintenancePerKm, fixedPerKm: j.fixedPerKm, depreciationPerKm: j.depreciationPerKm, origin: 'ASSUMPTION' });
    expect(c.statusCode).toBe(201);
    expect((c.json() as { totalPerKm: number }).totalPerKm).toBeCloseTo(1.0089, 3);
  });

  it('exige preço do combustível para sugerir', async () => {
    const v = await post('/vehicles', a.auth, { name: 'Sem preço', category: 'SEDAN' });
    const r = await post(`/vehicles/${(v.json() as { id: string }).id}/cost-suggestion`, a.auth, {});
    expect(r.statusCode).toBe(400);
    expect((r.json() as { error: string }).error).toBe('FUEL_PRICE_REQUIRED');
  });

  it('nova confirmação desativa o perfil anterior (só um ativo)', async () => {
    await post(`/vehicles/${vehicleId}/cost-profile`, a.auth, { fuelPerKm: 0.6, maintenancePerKm: 0.2, fixedPerKm: 0.1, depreciationPerKm: 0.1, origin: 'MANUAL' });
    expect(await prisma.vehicleCostProfile.count({ where: { tenantId: a.tenantId, vehicleId, active: true } })).toBe(1);
    const cfg = (await get('/copilot/config', a.auth)).json() as { costPerKm: number; costConfigured: boolean; costOrigin: string };
    expect(cfg.costPerKm).toBeCloseTo(1.0, 4);
    expect(cfg.costOrigin).toBe('MANUAL');
    expect(cfg.costConfigured).toBe(true);
  });

  it('métricas do dia: bruto/líquido por km, por hora, gastos e custos fixos rateados', async () => {
    const now = new Date().toISOString();
    expect((await post('/trips', a.auth, { app: 'UBER', amount: 30, km: 10, minutes: 30, startedAt: now })).statusCode).toBe(201);
    expect((await post('/trips', a.auth, { app: '99', amount: 20, km: 8, minutes: 20, startedAt: now })).statusCode).toBe(201);
    const cat = ((await get('/categories', a.auth)).json() as { items: { id: string; name: string; kind: string }[] }).items.find((c) => c.name === 'Bônus')!;
    expect((await post('/transactions', a.auth, { kind: 'INCOME', amount: 10, categoryId: cat.id, date: now, description: 'bônus' })).statusCode).toBe(201);
    expect((await post('/fuel-entries', a.auth, { vehicleId, date: now, liters: 5, pricePerLiter: 6, odometer: 50010 })).statusCode).toBe(201);
    expect((await post('/fixed-costs', a.auth, { name: 'Aluguel', monthlyAmount: 300 })).statusCode).toBe(201);

    const m = (await get('/metrics/summary?period=day', a.auth)).json() as { current: Record<string, number> & { byApp: { app: string; perKm: number }[]; expensesByCategory: { category: string; amount: number }[] } };
    const s = m.current;
    expect(s.gross).toBe(60);
    expect(s.expenses).toBe(40); // 30 combustível + 10 fixo rateado (300/30)
    expect(s.net).toBe(20);
    expect(s.km).toBe(18);
    expect(s.trips).toBe(2);
    expect(s.avgTicket).toBe(25);
    expect(s.grossPerKm).toBe(3.33);
    expect(s.netPerKm).toBe(1.11);
    expect(s.grossPerHour).toBe(72); // 60 / (50min = 0,8333h)
    expect(s.avgDailyGrossPerKm).toBe(3.33);
    expect(s.expensesByCategory.map((e) => e.category).sort()).toEqual(['Combustível', 'Custos fixos']);
    expect(m.current.byApp.find((x) => x.app === 'UBER')?.perKm).toBe(3);
  });

  it('ranking de corridas por R$/km e consumo real por abastecimento', async () => {
    const t = (await get('/trips?from=2000-01-01&to=2100-01-01', a.auth)).json() as { best: { app: string; perKm: number }[]; worst: { perKm: number }[] };
    expect(t.best[0].perKm).toBe(3);
    expect(t.best[0].app).toBe('UBER');
    expect(t.worst[0].perKm).toBe(2.5);
    await post('/fuel-entries', a.auth, { vehicleId, date: new Date().toISOString(), liters: 20, pricePerLiter: 6, odometer: 50210 });
    const c = (await get(`/vehicles/${vehicleId}/consumption`, a.auth)).json() as { kmPerLiter: number };
    expect(c.kmPerLiter).toBe(10); // 200 km rodados / 20 L do 2º abastecimento
  });

  it('metas: progresso medido sobre o líquido do período', async () => {
    expect((await app.inject({ method: 'PUT', url: '/goals', headers: a.auth, payload: { period: 'MONTHLY', amount: 100 } })).statusCode).toBe(200);
    const g = (await get('/goals', a.auth)).json() as { items: { period: string; target: number; pct: number; remaining: number }[] };
    const monthly = g.items.find((i) => i.period === 'MONTHLY')!;
    expect(monthly.target).toBe(100);
    // líquido do mês está negativo (custos fixos e combustível > ganhos): % nunca fica negativa
    expect(monthly.pct).toBe(0);
    expect(monthly.remaining).toBeGreaterThanOrEqual(100);
    expect(g.items.find((i) => i.period === 'DAILY')!.target).toBe(0);
  });

  it('jornada: inicia, impede 2ª aberta, encerra com km', async () => {
    const s = await post('/shifts/start', a.auth, { startedAt: new Date(Date.now() - 3600000).toISOString(), app: 'UBER' });
    expect(s.statusCode).toBe(201);
    expect((await post('/shifts/start', a.auth, {})).statusCode).toBe(409);
    const id = (s.json() as { id: string }).id;
    const e = await post(`/shifts/${id}/end`, a.auth, { km: 42.5 });
    expect(e.statusCode).toBe(200);
    expect((await post(`/shifts/${id}/end`, a.auth, { km: 1 })).statusCode).toBe(409);
  });

  it('alerta de manutenção quando faltam <= 1000 km', async () => {
    await post('/maintenance-entries', a.auth, { vehicleId, date: new Date().toISOString(), type: 'OLEO', amount: 250, odometer: 49500, nextDueKm: 50500 });
    const r = (await get('/maintenance-alerts', a.auth)).json() as { items: { type: string; kmLeft: number }[] };
    expect(r.items).toEqual([expect.objectContaining({ type: 'OLEO', kmLeft: 500 })]);
  });
});

describe('Fase 4 — Copiloto e corrida particular', () => {
  it('avalia a corrida com a regra do app Android e respeita os mínimos configurados', async () => {
    const u = await signup(app);
    const v = await post('/vehicles', u.auth, { name: 'Carro', category: 'HATCH', fuelPrice: 6, monthlyKm: 4000 });
    const id = (v.json() as { id: string }).id;
    await post(`/vehicles/${id}/cost-profile`, u.auth, { fuelPerKm: 0.5, maintenancePerKm: 0.2, fixedPerKm: 0.1, depreciationPerKm: 0.15, origin: 'MANUAL' }); // 0.95/km
    await app.inject({ method: 'PUT', url: '/copilot/settings', headers: u.auth, payload: { minPerKm: 1.72, minPerHour: 34.43, warnTolerancePct: 15, activeApps: ['UBER', '99'] } });

    const good = (await post('/copilot/evaluate', u.auth, { amount: 28.1, km: 9.2, minutes: 24 })).json() as { verdict: string; perKm: number; perHour: number; profit: number; costConfigured: boolean };
    expect(good.verdict).toBe('BOA');
    expect(good.perKm).toBe(3.05);
    expect(good.perHour).toBe(70.25);
    expect(good.profit).toBe(19.36);
    expect(good.costConfigured).toBe(true);

    const bad = (await post('/copilot/evaluate', u.auth, { amount: 10, km: 10, minutes: 40 })).json() as { verdict: string };
    expect(bad.verdict).toBe('RUIM');

    const bad2 = await post('/copilot/evaluate', u.auth, { amount: 10, km: 0, minutes: 10 });
    expect(bad2.statusCode).toBe(400);
  });

  it('corrida particular sugere preço acima do custo+30% e dos mínimos', async () => {
    const u = await signup(app);
    const v = await post('/vehicles', u.auth, { name: 'Carro' });
    await post(`/vehicles/${(v.json() as { id: string }).id}/cost-profile`, u.auth, { fuelPerKm: 0.5, maintenancePerKm: 0.2, fixedPerKm: 0.1, depreciationPerKm: 0.2, origin: 'MANUAL' }); // 1.00/km
    const r = (await post('/private-ride/simulate', u.auth, { km: 10, minutes: 20 })).json() as { suggested: number; cost: number; minimum: number };
    // mínimos padrão: 1,80/km → 18 ; 30/h → 10 ; piso custo*1,3 = 13 → sugerido 18
    expect(r.cost).toBe(10);
    expect(r.suggested).toBe(18);
    expect(r.minimum).toBe(13);
  });
});

describe('Fase 5 — importação, relatórios e PDF', () => {
  it('importa CSV da Uber (formato BR) com dedupe por id e reporta linhas inválidas', async () => {
    const u = await signup(app);
    const csv = [
      'ID;Data;Valor;Distância (km);Duração',
      'A1;10/12/2026 08:30;R$ 28,10;9,2;24 min',
      'A2;10/12/2026 09:15;R$ 1.015,50;12;00:35',
      'A3;data-ruim;10;5;10',
    ].join('\n');
    const r1 = await post('/imports/trips-csv', u.auth, { source: 'UBER', csv });
    expect(r1.statusCode).toBe(201);
    expect(r1.json()).toMatchObject({ total: 2, imported: 2, skipped: 0, invalid: 1 });
    const r2 = await post('/imports/trips-csv', u.auth, { source: 'UBER', csv });
    expect(r2.json()).toMatchObject({ imported: 0, skipped: 2 });
    const trips = (await get('/trips?from=2026-12-10&to=2026-12-10', u.auth)).json() as { items: { amount: number; km: number; minutes: number; source: string }[] };
    expect(trips.items).toHaveLength(2);
    expect(trips.items.find((t) => t.amount === 1015.5)?.minutes).toBe(35);
    expect(trips.items[0].source).toBe('IMPORT');
  });

  it('rejeita CSV sem as colunas necessárias', async () => {
    const u = await signup(app);
    const r = await post('/imports/trips-csv', u.auth, { source: 'UBER', csv: 'foo;bar\n1;2\n3;4' });
    expect(r.statusCode).toBe(400);
    expect((r.json() as { error: string }).error).toBe('IMPORT_EMPTY');
  });

  it('relatório traz comparativo e insights; PDF é gerado', async () => {
    const u = await signup(app);
    const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
    await post('/trips', u.auth, { app: 'UBER', amount: 100, km: 40, minutes: 90, startedAt: day(0) });
    await post('/trips', u.auth, { app: '99', amount: 60, km: 40, minutes: 90, startedAt: day(0) });
    await post('/trips', u.auth, { app: 'UBER', amount: 50, km: 25, minutes: 60, startedAt: day(10) });
    const o = (await get('/reports/overview?period=month', u.auth)).json() as { current: { gross: number }; insights: { kind: string }[] };
    expect(o.current.gross).toBeGreaterThan(0);
    expect(o.insights.some((i) => i.kind === 'app')).toBe(true);
    const pdf = await get('/reports/pdf?period=month', u.auth);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('dashboard devolve dia, semana e mês numa chamada', async () => {
    const u = await signup(app);
    const d = (await get('/dashboard', u.auth)).json() as { day: unknown; week: unknown; month: unknown; monthGoal: number | null };
    expect(d.day && d.week && d.month).toBeTruthy();
    expect(d.monthGoal).toBeNull();
  });
});

describe('Isolamento entre tenants (multi-tenant)', () => {
  it('um tenant nunca lê, altera ou apaga dados de outro', async () => {
    const a = await signup(app);
    const b = await signup(app);
    const v = await post('/vehicles', a.auth, { name: 'Carro do A' });
    const vid = (v.json() as { id: string }).id;
    const tx = await post('/transactions', a.auth, { kind: 'EXPENSE', amount: 50, date: new Date().toISOString() });
    const txid = (tx.json() as { id: string }).id;
    const trip = await post('/trips', a.auth, { app: 'UBER', amount: 10, km: 5, minutes: 10, startedAt: new Date().toISOString() });
    const tid = (trip.json() as { id: string }).id;

    expect(((await get('/vehicles', b.auth)).json() as { items: unknown[] }).items).toHaveLength(0);
    expect((await app.inject({ method: 'PUT', url: `/vehicles/${vid}`, headers: b.auth, payload: { name: 'hack' } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/vehicles/${vid}`, headers: b.auth })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/transactions/${txid}`, headers: b.auth })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/trips/${tid}`, headers: b.auth })).statusCode).toBe(404);
    expect((await post(`/vehicles/${vid}/cost-suggestion`, b.auth, {})).statusCode).toBe(404);
    // B não consegue lançar fuel em veículo de A
    expect((await post('/fuel-entries', b.auth, { vehicleId: vid, date: new Date().toISOString(), liters: 1, pricePerLiter: 5 })).statusCode).toBe(404);
    const sum = (await get('/metrics/summary?period=month', b.auth)).json() as { current: { gross: number; expenses: number } };
    expect(sum.current.gross).toBe(0);
    // dados de A continuam intactos
    expect(await prisma.vehicle.count({ where: { id: vid } })).toBe(1);
    expect(await prisma.transaction.count({ where: { id: txid } })).toBe(1);
  });
});

describe('Agentes de IA — chave global do produto (admin)', () => {
  const adminAuth = () => ({ authorization: `Bearer ${app.jwt.sign({ kind: 'admin', tenantId: 'ADMIN', userId: 'x', role: 'super-admin' })}` });

  it('lista o agente pré-cadastrado sem expor a chave; salva chave cifrada (write-only); valida o modelo', async () => {
    const list = (await get('/admin/ai-agents', adminAuth())).json() as { items: { id: string; slug: string; apiKeyConfigured: boolean }[]; catalog: Record<string, string[]> };
    const agent = list.items.find((i) => i.slug === 'custo-por-km')!;
    expect(agent.apiKeyConfigured).toBe(false);

    const bad = await app.inject({ method: 'PUT', url: `/admin/ai-agents/${agent.id}`, headers: adminAuth(), payload: { model: 'gpt-4' } });
    expect(bad.statusCode).toBe(400);

    const secret = 'gsk_SEGREDO_SUPER_SECRETO_1234';
    const ok = await app.inject({ method: 'PUT', url: `/admin/ai-agents/${agent.id}`, headers: adminAuth(), payload: { apiKey: secret, model: 'llama-3.3-70b-versatile' } });
    expect(ok.statusCode).toBe(200);
    expect(ok.body).not.toContain('SEGREDO');
    expect(ok.json()).toMatchObject({ apiKeyConfigured: true, apiKeyLast4: '1234', model: 'llama-3.3-70b-versatile' });
    const row = await prisma.aiAgent.findUniqueOrThrow({ where: { id: agent.id } });
    expect(row.apiKeyEnc).toBeTruthy();
    expect(row.apiKeyEnc).not.toContain('SEGREDO'); // cifrada no banco
    const audit = await prisma.auditLog.findFirst({ where: { action: 'ai-agent.update' } });
    expect(audit?.detail).not.toContain('SEGREDO');

    // chave inválida → provider recusa → erro genérico, sem vazar a chave; sugestão cai nas premissas
    const t = await app.inject({ method: 'POST', url: `/admin/ai-agents/${agent.id}/test`, headers: adminAuth() });
    expect(t.statusCode).toBe(502);
    expect(t.body).not.toContain('SEGREDO');

    // atualizar sem apiKey mantém a chave atual
    await app.inject({ method: 'PUT', url: `/admin/ai-agents/${agent.id}`, headers: adminAuth(), payload: { isActive: true } });
    expect((await prisma.aiAgent.findUniqueOrThrow({ where: { id: agent.id } })).apiKeyLast4).toBe('1234');
  });

  it('usuário comum não acessa os agentes; tenant não vê agente global', async () => {
    const u = await signup(app);
    expect((await get('/admin/ai-agents', u.auth)).statusCode).toBe(401);
  });

  it('com chave inválida a sugestão de custo cai nas premissas (nunca erro 500)', async () => {
    const u = await signup(app);
    const v = await post('/vehicles', u.auth, { name: 'Carro', category: 'SEDAN', fuelType: 'GASOLINA', fuelPrice: 6.2, monthlyKm: 5000 });
    const r = await post(`/vehicles/${(v.json() as { id: string }).id}/cost-suggestion`, u.auth, {});
    expect(r.statusCode).toBe(200);
    expect((r.json() as { origin: string }).origin).toBe('ASSUMPTION');
  });
});

describe('Corrida particular — origem e destino (CEP/endereço)', () => {
  let a: Awaited<ReturnType<typeof signup>>;
  beforeAll(async () => {
    a = await signup(app);
    await post('/vehicles', a.auth, { name: 'Onix', category: 'HATCH', fuelType: 'FLEX', ownership: 'PROPRIO', fuelPrice: 6, monthlyKm: 4000, odometer: 1000 });
  });

  const stubFetch = (handler: (url: string) => unknown) =>
    vi.stubGlobal('fetch', async (url: string) => {
      const body = handler(String(url));
      return { ok: body !== null, status: body === null ? 500 : 200, json: async () => body } as Response;
    });
  afterEach(() => vi.unstubAllGlobals());

  it('calcula km/tempo pela rota (CEP + endereço) e sugere o preço', async () => {
    stubFetch((u) => {
      if (u.includes('/api/cep/v2/01310100')) return { street: 'Avenida Paulista', neighborhood: 'Bela Vista', city: 'Sao Paulo', state: 'SP', location: { coordinates: { latitude: '-23.56', longitude: '-46.65' } } };
      if (u.includes('/search?')) return [{ lat: '-23.6', lon: '-46.7', display_name: 'Rua X, Sao Paulo' }];
      if (u.includes('/route/v1/driving/')) return { code: 'Ok', routes: [{ distance: 12345, duration: 1500 }] };
      return null;
    });
    const r = await post('/private-ride/simulate', a.auth, { origin: '01310-100', destination: 'Rua X 100, Sao Paulo' });
    expect(r.statusCode).toBe(200);
    const b = r.json() as { km: number; minutes: number; suggested: number; route: { origin: string } };
    expect(b.km).toBe(12.3);
    expect(b.minutes).toBe(25);
    expect(b.suggested).toBeGreaterThan(0);
    expect(b.route.origin).toContain('Avenida Paulista');
  });

  it('endereço inexistente → 422; serviço fora do ar → 502; sem dados → 400', async () => {
    stubFetch((u) => (u.includes('/search?') ? [] : null));
    expect((await post('/private-ride/simulate', a.auth, { origin: 'lugar nenhum xyz', destination: 'outro lugar' })).statusCode).toBe(422);
    stubFetch(() => null);
    expect((await post('/private-ride/simulate', a.auth, { origin: 'Rua A 1', destination: 'Rua B 2' })).statusCode).toBe(502);
    expect((await post('/private-ride/simulate', a.auth, {})).statusCode).toBe(400);
  });

  it('continua aceitando km e tempo manuais', async () => {
    const r = await post('/private-ride/simulate', a.auth, { km: 10, minutes: 20 });
    expect(r.statusCode).toBe(200);
    expect((r.json() as { route: unknown }).route).toBeNull();
  });
});

describe('Corrida particular — consulta de endereço na internet', () => {
  let a: Awaited<ReturnType<typeof signup>>;
  beforeAll(async () => {
    a = await signup(app);
  });
  const stub = (handler: (u: string) => unknown) =>
    vi.stubGlobal('fetch', async (url: string) => {
      const body = handler(String(url));
      return { ok: body !== null, status: 200, json: async () => body } as Response;
    });
  afterEach(() => vi.unstubAllGlobals());

  it('lista candidatos para o motorista escolher e usa o ponto escolhido na rota', async () => {
    stub((u) => {
      if (u.includes('/search?')) return [
        { lat: '-23.5', lon: '-46.6', display_name: 'Aeroporto de Guarulhos, Guarulhos, SP' },
        { lat: '-23.6', lon: '-46.65', display_name: 'Aeroporto de Congonhas, Sao Paulo, SP' },
      ];
      if (u.includes('/route/v1/')) return { code: 'Ok', routes: [{ distance: 30000, duration: 2400 }] };
      return null;
    });
    const r = await post('/private-ride/lookup', a.auth, { query: 'aeroporto' });
    expect(r.statusCode).toBe(200);
    const items = (r.json() as { items: { label: string; lat: number; lon: number }[] }).items;
    expect(items).toHaveLength(2);
    const sim = await post('/private-ride/simulate', a.auth, { origin: items[0], destination: items[1] });
    expect(sim.statusCode).toBe(200);
    const body = sim.json() as { km: number; route: { origin: string } };
    expect(body.km).toBe(30);
    expect(body.route.origin).toContain('Guarulhos');
  });

  it('endereço desconhecido → 422; serviço fora → 502; consulta curta → 400', async () => {
    stub(() => []);
    expect((await post('/private-ride/lookup', a.auth, { query: 'xyzxyz' })).statusCode).toBe(422);
    stub(() => null);
    expect((await post('/private-ride/lookup', a.auth, { query: 'Rua A 1' })).statusCode).toBe(502);
    expect((await post('/private-ride/lookup', a.auth, { query: 'a' })).statusCode).toBe(400);
  });
});

describe('Corrida particular — preço inteiro, mínimo R$ 10 e desconto acima de 30 km', () => {
  let a: Awaited<ReturnType<typeof signup>>;
  beforeAll(async () => {
    a = await signup(app);
  });
  type Price = { suggested: number; minimum: number; priceBeforeDiscount: number; discountPct: number; discountAvailable: boolean };
  const sim = async (payload: object) => (await post('/private-ride/simulate', a.auth, payload)).json() as Price;

  it('corrida curta fica em R$ 10 (inteiro)', async () => {
    const r = await sim({ km: 1, minutes: 2 });
    expect(r.suggested).toBe(10);
    expect(r.minimum).toBeGreaterThanOrEqual(10);
    expect(Number.isInteger(r.suggested)).toBe(true);
  });

  it('desconto só vale acima de 30 km', async () => {
    const short = await sim({ km: 30, minutes: 40, discountPct: 20 });
    expect(short.discountAvailable).toBe(false);
    expect(short.discountPct).toBe(0);
    const long = await sim({ km: 45, minutes: 60, discountPct: 20 });
    expect(long.discountAvailable).toBe(true);
    expect(long.discountPct).toBe(20);
    expect(long.suggested).toBeLessThan(long.priceBeforeDiscount);
    expect(long.suggested).toBeGreaterThanOrEqual(long.minimum);
    expect(Number.isInteger(long.suggested)).toBe(true);
    expect((await post('/private-ride/simulate', a.auth, { km: 45, minutes: 60, discountPct: 80 })).statusCode).toBe(400);
  });
});
