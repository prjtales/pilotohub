import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma, num } from '../../lib/prisma';
import { AppError } from '../../lib/errors';
import { endOfDay, periodRange, startOfDay } from '../../lib/dates';
import { parseTripsCsv } from '../../services/csv-import.service';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const APPS = ['UBER', '99', 'INDRIVE', 'IFOOD', 'PARTICULAR', 'OUTRO'] as const;

const tripSchema = z.object({
  app: z.enum(APPS),
  amount: z.number().min(0).max(100000),
  km: z.number().positive().max(2000),
  minutes: z.number().int().positive().max(1440),
  startedAt: z.coerce.date(),
  customerId: z.string().min(1).optional().nullable(), // só para corrida PARTICULAR (faturamento)
});
const shiftStart = z.object({ startedAt: z.coerce.date().optional(), app: z.enum(APPS).optional().nullable(), notes: z.string().max(300).optional().nullable() });
const shiftEnd = z.object({ endedAt: z.coerce.date().optional(), km: z.number().min(0).max(3000) });
const importSchema = z.object({ source: z.enum(APPS).default('UBER'), csv: z.string().min(10).max(1_500_000) });

export async function rideRoutes(app: FastifyInstance) {
  const pre = { preHandler: [app.requireAccess] };
  const idParam = z.object({ id: z.string().min(1) });

  // ---- corridas
  app.get('/trips', pre, async (req) => {
    const q = z.object({ from: ymd.optional(), to: ymd.optional(), app: z.enum(APPS).optional() }).parse(req.query);
    const from = q.from ?? periodRange('month').from;
    const to = q.to ?? periodRange('month').to;
    const trips = await prisma.trip.findMany({
      where: { tenantId: req.user.tenantId, startedAt: { gte: startOfDay(from), lte: endOfDay(to) }, ...(q.app ? { app: q.app } : {}) },
      orderBy: { startedAt: 'desc' },
      take: 1000,
      include: { customer: { select: { name: true } } },
    });
    const items = trips.map((t) => ({
      ...t,
      perKm: num(t.km) > 0 ? Math.round((num(t.amount) / num(t.km)) * 100) / 100 : 0,
      perHour: t.minutes > 0 ? Math.round((num(t.amount) / (t.minutes / 60)) * 100) / 100 : 0,
    }));
    const ranked = [...items].sort((a, b) => b.perKm - a.perKm);
    return { items, best: ranked.slice(0, 3), worst: ranked.slice(-3).reverse() };
  });
  app.post('/trips', pre, async (req, reply) => {
    const b = tripSchema.parse(req.body);
    if (b.customerId) {
      if (b.app !== 'PARTICULAR') throw new AppError(400, 'INVALID_CUSTOMER', 'Cliente só pode ser vinculado a corridas particulares.');
      if (!(await prisma.customer.findFirst({ where: { id: b.customerId, tenantId: req.user.tenantId, active: true } }))) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Cliente não encontrado.');
    }
    return reply.status(201).send(await prisma.trip.create({ data: { ...b, customerId: b.customerId ?? null, tenantId: req.user.tenantId, source: 'MANUAL' } }));
  });
  app.delete('/trips/:id', pre, async (req) => {
    const { id } = idParam.parse(req.params);
    const t = await prisma.trip.findFirst({ where: { id, tenantId: req.user.tenantId } });
    if (!t) throw new AppError(404, 'NOT_FOUND');
    if (t.invoiceId) throw new AppError(409, 'TRIP_INVOICED', 'Corrida já faturada. Cancele a fatura antes de apagá-la.');
    await prisma.trip.delete({ where: { id } });
    return { ok: true };
  });

  // ---- jornadas
  app.get('/shifts', pre, async (req) => {
    const q = z.object({ from: ymd.optional(), to: ymd.optional() }).parse(req.query);
    const from = q.from ?? periodRange('month').from;
    const to = q.to ?? periodRange('month').to;
    const items = await prisma.shift.findMany({
      where: { tenantId: req.user.tenantId, startedAt: { gte: startOfDay(from), lte: endOfDay(to) } },
      orderBy: { startedAt: 'desc' },
      take: 500,
    });
    return { items, open: items.find((s) => !s.endedAt) ?? null };
  });
  app.post('/shifts/start', pre, async (req, reply) => {
    const b = shiftStart.parse(req.body ?? {});
    if (await prisma.shift.findFirst({ where: { tenantId: req.user.tenantId, endedAt: null } })) {
      throw new AppError(409, 'SHIFT_OPEN', 'Já existe uma jornada em andamento.');
    }
    return reply.status(201).send(await prisma.shift.create({ data: { tenantId: req.user.tenantId, startedAt: b.startedAt ?? new Date(), app: b.app ?? null, notes: b.notes ?? null } }));
  });
  app.post('/shifts/:id/end', pre, async (req) => {
    const { id } = idParam.parse(req.params);
    const b = shiftEnd.parse(req.body);
    const shift = await prisma.shift.findFirst({ where: { id, tenantId: req.user.tenantId } });
    if (!shift) throw new AppError(404, 'NOT_FOUND');
    if (shift.endedAt) throw new AppError(409, 'SHIFT_CLOSED', 'Jornada já encerrada.');
    const endedAt = b.endedAt ?? new Date();
    if (endedAt <= shift.startedAt) throw new AppError(400, 'INVALID_RANGE', 'Fim deve ser depois do início.');
    return prisma.shift.update({ where: { id }, data: { endedAt, km: b.km } });
  });
  app.delete('/shifts/:id', pre, async (req) => {
    const { id } = idParam.parse(req.params);
    const r = await prisma.shift.deleteMany({ where: { id, tenantId: req.user.tenantId } });
    if (!r.count) throw new AppError(404, 'NOT_FOUND');
    return { ok: true };
  });

  // ---- importação de extrato (CSV) — Uber/99 etc.; dedupe por externalId
  app.post('/imports/trips-csv', { ...pre, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const b = importSchema.parse(req.body);
    const parsed = parseTripsCsv(b.csv);
    if (!parsed.trips.length) {
      return reply.status(400).send({ error: 'IMPORT_EMPTY', message: 'Nenhuma corrida válida no arquivo.', errors: parsed.errors.slice(0, 20), header: parsed.header });
    }
    let imported = 0;
    let skipped = 0;
    for (const t of parsed.trips) {
      const appName = (APPS as readonly string[]).includes(t.app ?? '') ? (t.app as string) : b.source;
      const exists = await prisma.trip.findFirst({ where: { tenantId: req.user.tenantId, app: appName, externalId: t.externalId } });
      if (exists) {
        skipped++;
        continue;
      }
      await prisma.trip.create({
        data: { tenantId: req.user.tenantId, app: appName, amount: t.amount, km: t.km, minutes: t.minutes, startedAt: t.startedAt, source: 'IMPORT', externalId: t.externalId },
      });
      imported++;
    }
    await prisma.importJob.create({ data: { tenantId: req.user.tenantId, source: b.source, total: parsed.trips.length, imported, skipped } });
    return reply.status(201).send({ total: parsed.trips.length, imported, skipped, invalid: parsed.errors.length, errors: parsed.errors.slice(0, 20) });
  });
}
