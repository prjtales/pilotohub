import { AppError } from '../../lib/errors';
import { lookupAddress, routeBetween } from '../../services/route.service';
import type { FastifyInstance } from 'fastify';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { MAX_DISCOUNT_PCT, evaluateRide, priceRide } from '@pilotohub/shared';
import { prisma, num } from '../../lib/prisma';
import { periodRange, todayKey } from '../../lib/dates';
import { loadComparison, loadSummary, type Summary } from '../../services/metrics.service';
import { activeCostPerKm } from '../../services/cost.service';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const brl = (n: number) => `R$ ${n.toFixed(2).replace('.', ',')}`;

const rangeQuery = z.object({
  period: z.enum(['day', 'week', 'month']).optional(),
  from: ymd.optional(),
  to: ymd.optional(),
});
function resolveRange(q: z.infer<typeof rangeQuery>) {
  if (q.from && q.to) return { from: q.from, to: q.to };
  return periodRange(q.period ?? 'month', todayKey());
}

export function buildInsights(s: Summary, prev: Summary) {
  const out: { kind: string; title: string; text: string }[] = [];
  const best = [...s.weekdayNet].filter((w) => w.avgNet > 0).sort((a, b) => b.avgNet - a.avgNet)[0];
  const worst = [...s.weekdayNet].filter((w) => w.avgNet > 0).sort((a, b) => a.avgNet - b.avgNet)[0];
  if (best && worst && best.weekday !== worst.weekday && worst.avgNet > 0) {
    const pct = Math.round(((best.avgNet - worst.avgNet) / worst.avgNet) * 100);
    out.push({ kind: 'weekday', title: `${WEEKDAYS[best.weekday]} é o seu melhor dia`, text: `${brl(best.avgNet)} de líquido em média, ${pct}% acima de ${WEEKDAYS[worst.weekday].toLowerCase()}.` });
  }
  const topExp = s.expensesByCategory[0];
  if (topExp && s.expenses > 0) {
    out.push({ kind: 'expense', title: `${topExp.category} leva ${Math.round((topExp.amount / s.expenses) * 100)}% dos gastos`, text: `${brl(topExp.amount)} no período.` });
  }
  const apps = s.byApp.filter((a) => a.km > 0).sort((a, b) => b.perKm - a.perKm);
  if (apps.length >= 2) {
    out.push({ kind: 'app', title: `${apps[0].app} pagou mais por km`, text: `${brl(apps[0].perKm)}/km em ${apps[0].app} contra ${brl(apps[1].perKm)}/km em ${apps[1].app}.` });
  }
  if (prev.net !== 0) {
    const pct = Math.round(((s.net - prev.net) / Math.abs(prev.net)) * 100);
    out.push({ kind: 'trend', title: pct >= 0 ? `Líquido ${pct}% maior que o período anterior` : `Líquido ${Math.abs(pct)}% menor que o período anterior`, text: `${brl(s.net)} contra ${brl(prev.net)}.` });
  }
  return out;
}

// ponto de origem/destino: texto livre (endereço ou CEP) ou um endereço já escolhido na consulta
const spot = z.union([
  z.string().trim().min(3).max(200),
  z.object({ label: z.string().max(300), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }),
]);

export async function insightRoutes(app: FastifyInstance) {
  const pre = { preHandler: [app.requireAccess] };

  // ---- métricas
  app.get('/metrics/summary', pre, async (req) => {
    const { from, to } = resolveRange(rangeQuery.parse(req.query));
    return loadComparison(req.user.tenantId, from, to);
  });

  // ---- relatórios (comparativo + insights) e PDF
  app.get('/reports/overview', pre, async (req) => {
    const { from, to } = resolveRange(rangeQuery.parse(req.query));
    const c = await loadComparison(req.user.tenantId, from, to);
    return { ...c, insights: buildInsights(c.current, c.previous) };
  });

  app.get('/reports/pdf', pre, async (req, reply) => {
    const { from, to } = resolveRange(rangeQuery.parse(req.query));
    const tenant = await prisma.tenant.findUnique({ where: { id: req.user.tenantId } });
    const c = await loadComparison(req.user.tenantId, from, to);
    const s = c.current;
    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (b: Buffer) => chunks.push(b));
    const done = new Promise<Buffer>((res) => doc.on('end', () => res(Buffer.concat(chunks))));

    doc.fontSize(20).text('PilotoHub — Relatório', { align: 'left' });
    doc.fontSize(10).fillColor('#555').text(`${tenant?.name ?? ''} · ${from} a ${to}`).moveDown();
    doc.fillColor('#000').fontSize(12);
    const lines: [string, string][] = [
      ['Ganhos brutos', brl(s.gross)],
      ['Gastos', brl(s.expenses)],
      ['Líquido', brl(s.net)],
      ['Km rodados', s.km.toFixed(1)],
      ['Horas', s.hours.toFixed(1)],
      ['Corridas', String(s.trips)],
      ['Bruto por km', brl(s.grossPerKm)],
      ['Líquido por km', brl(s.netPerKm)],
      ['Bruto por hora', brl(s.grossPerHour)],
      ['Líquido por hora', brl(s.netPerHour)],
    ];
    for (const [k, v] of lines) doc.text(`${k}: ${v}`);
    doc.moveDown().fontSize(14).text('Para onde vai o dinheiro');
    doc.fontSize(11);
    for (const e of s.expensesByCategory) doc.text(`${e.category}: ${brl(e.amount)}`);
    doc.moveDown().fontSize(14).text('Por app');
    doc.fontSize(11);
    for (const a of s.byApp) doc.text(`${a.app}: ${brl(a.gross)} · ${a.trips} corridas · ${brl(a.perKm)}/km`);
    doc.moveDown().fontSize(14).text('Destaques');
    doc.fontSize(11);
    for (const i of buildInsights(s, c.previous)) doc.text(`• ${i.title} — ${i.text}`);
    doc.end();
    const pdf = await done;
    return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="pilotohub-${from}_${to}.pdf"`).send(pdf);
  });

  // ---- Copiloto
  const settingsSchema = z.object({
    minPerKm: z.number().min(0).max(50),
    minPerHour: z.number().min(0).max(500),
    warnTolerancePct: z.number().int().min(0).max(50),
    activeApps: z.array(z.enum(['UBER', '99', 'INDRIVE', 'IFOOD'])).max(4),
  });

  app.get('/copilot/settings', pre, async (req) => {
    const s = await prisma.copilotSettings.upsert({ where: { tenantId: req.user.tenantId }, create: { tenantId: req.user.tenantId }, update: {} });
    return { minPerKm: num(s.minPerKm), minPerHour: num(s.minPerHour), warnTolerancePct: s.warnTolerancePct, activeApps: s.activeApps };
  });
  app.put('/copilot/settings', pre, async (req) => {
    const b = settingsSchema.parse(req.body);
    const s = await prisma.copilotSettings.upsert({ where: { tenantId: req.user.tenantId }, create: { tenantId: req.user.tenantId, ...b }, update: b });
    return { minPerKm: num(s.minPerKm), minPerHour: num(s.minPerHour), warnTolerancePct: s.warnTolerancePct, activeApps: s.activeApps };
  });

  // Config consumida pelo app Android (cache local; o cálculo roda no aparelho)
  app.get('/copilot/config', pre, async (req) => {
    const s = await prisma.copilotSettings.upsert({ where: { tenantId: req.user.tenantId }, create: { tenantId: req.user.tenantId }, update: {} });
    const cost = await activeCostPerKm(req.user.tenantId);
    return {
      minPerKm: num(s.minPerKm),
      minPerHour: num(s.minPerHour),
      warnTolerancePct: s.warnTolerancePct,
      activeApps: s.activeApps,
      costPerKm: cost.costPerKm,
      costConfigured: cost.costPerKm > 0,
      costOrigin: cost.origin,
    };
  });

  // Mesma regra do Android — usada na tela "Teste você" do portal
  app.post('/copilot/evaluate', pre, async (req) => {
    const b = z.object({ amount: z.number().min(0).max(100000), km: z.number().positive().max(2000), minutes: z.number().positive().max(1440) }).parse(req.body);
    const s = await prisma.copilotSettings.upsert({ where: { tenantId: req.user.tenantId }, create: { tenantId: req.user.tenantId }, update: {} });
    const cost = await activeCostPerKm(req.user.tenantId);
    const result = evaluateRide(b, { costPerKm: cost.costPerKm, minPerKm: num(s.minPerKm), minPerHour: num(s.minPerHour), warnTolerancePct: s.warnTolerancePct });
    return { ...result, costPerKm: cost.costPerKm, costConfigured: cost.costPerKm > 0 };
  });

  // ---- corrida particular: sugestão de preço
  // consulta o endereço na internet para o motorista conferir antes de calcular
  app.post('/private-ride/lookup', { ...pre, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const { query } = z.object({ query: z.string().trim().min(3).max(200) }).parse(req.body);
    return { items: await lookupAddress(query) };
  });

  app.post('/private-ride/simulate', { ...pre, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const b = z
      .object({
        km: z.number().positive().max(2000).optional(),
        minutes: z.number().positive().max(1440).optional(),
        origin: spot.optional(),
        destination: spot.optional(),
        discountPct: z.number().min(0).max(MAX_DISCOUNT_PCT).optional(), // só vale acima de 30 km
      })
      .refine((v) => (v.origin && v.destination) || (v.km && v.minutes), { message: 'Informe origem e destino, ou km e tempo.' })
      .parse(req.body);
    // origem + destino (endereço ou CEP) → distância e tempo pela rota; senão usa km/tempo informados
    const route = b.origin && b.destination ? await routeBetween(b.origin, b.destination) : null;
    const km = route?.km ?? b.km!;
    const minutes = route?.minutes ?? b.minutes!;
    const s = await prisma.copilotSettings.upsert({ where: { tenantId: req.user.tenantId }, create: { tenantId: req.user.tenantId }, update: {} });
    const cost = await activeCostPerKm(req.user.tenantId);
    const price = priceRide({ km, minutes, costPerKm: cost.costPerKm, minPerKm: num(s.minPerKm), minPerHour: num(s.minPerHour), discountPct: b.discountPct });
    return {
      ...price,
      costConfigured: cost.costPerKm > 0,
      km,
      minutes,
      route: route ? { origin: route.origin.label, destination: route.destination.label } : null,
    };
  });

  // dashboard: tudo que a home precisa numa chamada
  app.get('/dashboard', pre, async (req) => {
    const tenantId = req.user.tenantId;
    const today = todayKey();
    const [day, week, month] = await Promise.all((['day', 'week', 'month'] as const).map((p) => { const r = periodRange(p, today); return loadSummary(tenantId, r.from, r.to); }));
    const goal = await prisma.goal.findUnique({ where: { tenantId_period: { tenantId, period: 'MONTHLY' } } });
    const cost = await activeCostPerKm(tenantId);
    return { day, week, month, monthGoal: goal ? num(goal.amount) : null, costPerKm: cost.costPerKm };
  });
}
