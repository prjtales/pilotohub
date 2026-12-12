import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma, num } from '../../lib/prisma';
import { AppError } from '../../lib/errors';
import { endOfDay, periodRange, startOfDay, todayKey } from '../../lib/dates';
import { loadSummary } from '../../services/metrics.service';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const rangeQuery = z.object({ from: ymd.optional(), to: ymd.optional(), app: z.string().max(20).optional(), kind: z.enum(['INCOME', 'EXPENSE']).optional() });

const txSchema = z.object({
  kind: z.enum(['INCOME', 'EXPENSE']),
  amount: z.number().positive().max(1_000_000),
  app: z.string().trim().max(20).optional().nullable(),
  categoryId: z.string().optional().nullable(),
  date: z.coerce.date(),
  description: z.string().trim().max(300).optional().nullable(),
});
const catSchema = z.object({ name: z.string().trim().min(1).max(60), kind: z.enum(['INCOME', 'EXPENSE']) });
const goalSchema = z.object({ period: z.enum(['DAILY', 'WEEKLY', 'MONTHLY']), amount: z.number().positive().max(10_000_000) });

export async function financeRoutes(app: FastifyInstance) {
  const pre = { preHandler: [app.requireAccess] };
  const idParam = z.object({ id: z.string().min(1) });

  async function assertCategory(tenantId: string, categoryId?: string | null) {
    if (categoryId && !(await prisma.category.findFirst({ where: { id: categoryId, tenantId } }))) {
      throw new AppError(400, 'INVALID_CATEGORY', 'Categoria inválida.');
    }
  }

  // ---- categorias
  app.get('/categories', pre, async (req) => ({
    items: await prisma.category.findMany({ where: { tenantId: req.user.tenantId }, orderBy: [{ kind: 'asc' }, { name: 'asc' }] }),
  }));
  app.post('/categories', pre, async (req, reply) => {
    const b = catSchema.parse(req.body);
    const exists = await prisma.category.findFirst({ where: { tenantId: req.user.tenantId, name: b.name, kind: b.kind } });
    if (exists) throw new AppError(409, 'CATEGORY_EXISTS', 'Categoria já existe.');
    return reply.status(201).send(await prisma.category.create({ data: { ...b, tenantId: req.user.tenantId } }));
  });
  app.delete('/categories/:id', pre, async (req) => {
    const { id } = idParam.parse(req.params);
    const r = await prisma.category.deleteMany({ where: { id, tenantId: req.user.tenantId } });
    if (!r.count) throw new AppError(404, 'NOT_FOUND');
    await prisma.transaction.updateMany({ where: { tenantId: req.user.tenantId, categoryId: id }, data: { categoryId: null } });
    return { ok: true };
  });

  // ---- lançamentos (extrato)
  app.get('/transactions', pre, async (req) => {
    const q = rangeQuery.parse(req.query);
    const from = q.from ?? periodRange('month').from;
    const to = q.to ?? periodRange('month').to;
    const items = await prisma.transaction.findMany({
      where: { tenantId: req.user.tenantId, date: { gte: startOfDay(from), lte: endOfDay(to) }, ...(q.app ? { app: q.app } : {}), ...(q.kind ? { kind: q.kind } : {}) },
      orderBy: { date: 'desc' },
      take: 500,
    });
    const income = items.filter((t) => t.kind === 'INCOME').reduce((s, t) => s + num(t.amount), 0);
    const expense = items.filter((t) => t.kind === 'EXPENSE').reduce((s, t) => s + num(t.amount), 0);
    return { items, totals: { income, expense, balance: income - expense } };
  });
  app.post('/transactions', pre, async (req, reply) => {
    const b = txSchema.parse(req.body);
    await assertCategory(req.user.tenantId, b.categoryId);
    return reply.status(201).send(await prisma.transaction.create({ data: { ...b, app: b.app?.toUpperCase() ?? null, tenantId: req.user.tenantId } }));
  });
  app.put('/transactions/:id', pre, async (req) => {
    const { id } = idParam.parse(req.params);
    const b = txSchema.partial().parse(req.body);
    await assertCategory(req.user.tenantId, b.categoryId);
    const r = await prisma.transaction.updateMany({ where: { id, tenantId: req.user.tenantId }, data: b });
    if (!r.count) throw new AppError(404, 'NOT_FOUND');
    return prisma.transaction.findFirst({ where: { id, tenantId: req.user.tenantId } });
  });
  app.delete('/transactions/:id', pre, async (req) => {
    const { id } = idParam.parse(req.params);
    const r = await prisma.transaction.deleteMany({ where: { id, tenantId: req.user.tenantId } });
    if (!r.count) throw new AppError(404, 'NOT_FOUND');
    return { ok: true };
  });

  // ---- metas (progresso medido sobre o LÍQUIDO do período)
  app.get('/goals', pre, async (req) => {
    const tenantId = req.user.tenantId;
    const goals = await prisma.goal.findMany({ where: { tenantId } });
    const periods = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month' } as const;
    const items = await Promise.all(
      (['DAILY', 'WEEKLY', 'MONTHLY'] as const).map(async (p) => {
        const goal = goals.find((g) => g.period === p);
        const { from, to } = periodRange(periods[p], todayKey());
        const s = await loadSummary(tenantId, from, to);
        const target = goal ? num(goal.amount) : 0;
        return {
          period: p,
          target,
          achieved: s.net,
          remaining: Math.max(0, Math.round((target - s.net) * 100) / 100),
          pct: target > 0 ? Math.max(0, Math.min(100, Math.round((s.net / target) * 100))) : 0,
          from,
          to,
        };
      }),
    );
    return { items };
  });
  app.put('/goals', pre, async (req) => {
    const b = goalSchema.parse(req.body);
    return prisma.goal.upsert({
      where: { tenantId_period: { tenantId: req.user.tenantId, period: b.period } },
      create: { ...b, tenantId: req.user.tenantId },
      update: { amount: b.amount },
    });
  });
  app.delete('/goals/:period', pre, async (req) => {
    const { period } = z.object({ period: z.enum(['DAILY', 'WEEKLY', 'MONTHLY']) }).parse(req.params);
    await prisma.goal.deleteMany({ where: { tenantId: req.user.tenantId, period } });
    return { ok: true };
  });
}
