import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma, num } from '../../lib/prisma';
import { AppError } from '../../lib/errors';
import { suggestCost } from '../../services/cost.service';

const FUELS = ['GASOLINA', 'ETANOL', 'FLEX', 'GNV', 'DIESEL', 'ELETRICO'] as const;
const vehicleSchema = z.object({
  name: z.string().trim().min(1).max(80),
  brand: z.string().trim().max(60).optional().nullable(),
  model: z.string().trim().max(60).optional().nullable(),
  year: z.number().int().min(1980).max(2100).optional().nullable(),
  category: z.enum(['MINI', 'HATCH', 'SEDAN', 'SUV', 'PICKUP']).optional().nullable(),
  fuelType: z.enum(FUELS).default('FLEX'),
  ownership: z.enum(['PROPRIO', 'ALUGADO', 'FINANCIADO']).default('PROPRIO'),
  kmPerLiter: z.number().positive().max(40).optional().nullable(),
  fuelPrice: z.number().positive().max(30).optional().nullable(),
  monthlyKm: z.number().int().positive().max(20000).optional().nullable(),
  odometer: z.number().int().min(0).optional().nullable(),
});

const fuelSchema = z.object({
  vehicleId: z.string().optional().nullable(),
  date: z.coerce.date(),
  liters: z.number().positive().max(500),
  pricePerLiter: z.number().positive().max(30),
  odometer: z.number().int().min(0).optional().nullable(),
  fullTank: z.boolean().default(true),
});
const maintSchema = z.object({
  vehicleId: z.string().optional().nullable(),
  date: z.coerce.date(),
  type: z.string().trim().min(1).max(40),
  description: z.string().trim().max(300).optional().nullable(),
  amount: z.number().positive().max(200000),
  odometer: z.number().int().min(0).optional().nullable(),
  nextDueKm: z.number().int().min(0).optional().nullable(),
});
const fixedSchema = z.object({
  vehicleId: z.string().optional().nullable(),
  name: z.string().trim().min(1).max(80),
  monthlyAmount: z.number().positive().max(100000),
  active: z.boolean().default(true),
});
const profileSchema = z.object({
  fuelPerKm: z.number().min(0).max(20),
  maintenancePerKm: z.number().min(0).max(20),
  fixedPerKm: z.number().min(0).max(20),
  depreciationPerKm: z.number().min(0).max(20),
  origin: z.enum(['MANUAL', 'ASSUMPTION', 'AI']).default('MANUAL'),
  rationale: z.string().max(600).optional().nullable(),
});

export async function vehicleRoutes(app: FastifyInstance) {
  const pre = { preHandler: [app.requireAccess] };
  const idParam = z.object({ id: z.string().min(1) });

  async function ownVehicle(tenantId: string, id: string) {
    const v = await prisma.vehicle.findFirst({ where: { id, tenantId } });
    if (!v) throw new AppError(404, 'NOT_FOUND', 'Veículo não encontrado.');
    return v;
  }

  // ---- veículos
  app.get('/vehicles', pre, async (req) => ({
    items: await prisma.vehicle.findMany({ where: { tenantId: req.user.tenantId }, orderBy: { createdAt: 'asc' } }),
  }));
  app.post('/vehicles', pre, async (req, reply) =>
    reply.status(201).send(await prisma.vehicle.create({ data: { ...vehicleSchema.parse(req.body), tenantId: req.user.tenantId } })),
  );
  app.put('/vehicles/:id', pre, async (req) => {
    const { id } = idParam.parse(req.params);
    await ownVehicle(req.user.tenantId, id);
    return prisma.vehicle.update({ where: { id }, data: vehicleSchema.partial().parse(req.body) });
  });
  app.delete('/vehicles/:id', pre, async (req) => {
    const { id } = idParam.parse(req.params);
    await ownVehicle(req.user.tenantId, id);
    await prisma.$transaction([
      prisma.vehicleCostProfile.deleteMany({ where: { vehicleId: id, tenantId: req.user.tenantId } }),
      prisma.vehicle.deleteMany({ where: { id, tenantId: req.user.tenantId } }),
    ]);
    return { ok: true };
  });

  // ---- custo por km (premissas + IA + confirmação)
  app.get('/cost-assumptions', pre, async () => ({ items: await prisma.costAssumption.findMany({ orderBy: [{ category: 'asc' }, { fuelType: 'asc' }] }) }));

  app.get('/vehicles/:id/cost-profile', pre, async (req) => {
    const { id } = idParam.parse(req.params);
    await ownVehicle(req.user.tenantId, id);
    const profile = await prisma.vehicleCostProfile.findFirst({
      where: { tenantId: req.user.tenantId, vehicleId: id, active: true },
      orderBy: { createdAt: 'desc' },
    });
    return { profile };
  });

  // Proposta (NÃO grava). A IA sugere; o motorista revisa e confirma em POST abaixo.
  app.post('/vehicles/:id/cost-suggestion', { ...pre, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = idParam.parse(req.params);
    return suggestCost(req.user.tenantId, id);
  });

  app.post('/vehicles/:id/cost-profile', pre, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    await ownVehicle(req.user.tenantId, id);
    const b = profileSchema.parse(req.body);
    const total = Math.round((b.fuelPerKm + b.maintenancePerKm + b.fixedPerKm + b.depreciationPerKm) * 10000) / 10000;
    const created = await prisma.$transaction(async (tx) => {
      await tx.vehicleCostProfile.updateMany({ where: { tenantId: req.user.tenantId, vehicleId: id, active: true }, data: { active: false } });
      return tx.vehicleCostProfile.create({
        data: { tenantId: req.user.tenantId, vehicleId: id, ...b, totalPerKm: total, active: true },
      });
    });
    return reply.status(201).send(created);
  });

  // ---- combustível / manutenção / fixos
  const crud = <T extends z.ZodTypeAny>(path: string, model: 'fuelEntry' | 'maintenanceEntry' | 'fixedCost', schema: T, order: object, totalOf?: (b: z.infer<T>) => object) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const m = prisma[model] as any;
    app.get(path, pre, async (req) => ({ items: await m.findMany({ where: { tenantId: req.user.tenantId }, orderBy: order, take: 500 }) }));
    app.post(path, pre, async (req, reply) => {
      const b = schema.parse(req.body);
      if ((b as { vehicleId?: string | null }).vehicleId) await ownVehicle(req.user.tenantId, (b as { vehicleId: string }).vehicleId);
      const row = await m.create({ data: { ...b, ...(totalOf ? totalOf(b) : {}), tenantId: req.user.tenantId } });
      return reply.status(201).send(row);
    });
    app.put(`${path}/:id`, pre, async (req) => {
      const { id } = idParam.parse(req.params);
      const b = (schema as unknown as z.AnyZodObject).partial().parse(req.body);
      const r = await m.updateMany({ where: { id, tenantId: req.user.tenantId }, data: b });
      if (!r.count) throw new AppError(404, 'NOT_FOUND');
      return m.findFirst({ where: { id, tenantId: req.user.tenantId } });
    });
    app.delete(`${path}/:id`, pre, async (req) => {
      const { id } = idParam.parse(req.params);
      const r = await m.deleteMany({ where: { id, tenantId: req.user.tenantId } });
      if (!r.count) throw new AppError(404, 'NOT_FOUND');
      return { ok: true };
    });
  };
  crud('/fuel-entries', 'fuelEntry', fuelSchema, { date: 'desc' }, (b) => ({ total: Math.round(b.liters * b.pricePerLiter * 100) / 100 }));
  crud('/maintenance-entries', 'maintenanceEntry', maintSchema, { date: 'desc' });
  crud('/fixed-costs', 'fixedCost', fixedSchema, { createdAt: 'desc' });

  // consumo real (km/l) a partir dos abastecimentos com tanque cheio e odômetro
  app.get('/vehicles/:id/consumption', pre, async (req) => {
    const { id } = idParam.parse(req.params);
    await ownVehicle(req.user.tenantId, id);
    const fuel = await prisma.fuelEntry.findMany({
      where: { tenantId: req.user.tenantId, vehicleId: id, odometer: { not: null } },
      orderBy: { odometer: 'asc' },
    });
    if (fuel.length < 2) return { kmPerLiter: null, samples: fuel.length };
    const km = fuel[fuel.length - 1].odometer! - fuel[0].odometer!;
    const liters = fuel.slice(1).reduce((s, f) => s + num(f.liters), 0); // litros gastos desde o 1º abastecimento
    return { kmPerLiter: liters > 0 && km > 0 ? Math.round((km / liters) * 100) / 100 : null, samples: fuel.length };
  });

  // alertas de manutenção por km (próxima troca)
  app.get('/maintenance-alerts', pre, async (req) => {
    const tenantId = req.user.tenantId;
    const vehicles = await prisma.vehicle.findMany({ where: { tenantId, active: true } });
    const alerts: { vehicleId: string; type: string; nextDueKm: number; kmLeft: number }[] = [];
    for (const v of vehicles) {
      if (v.odometer == null) continue;
      const entries = await prisma.maintenanceEntry.findMany({ where: { tenantId, vehicleId: v.id, nextDueKm: { not: null } }, orderBy: { date: 'desc' } });
      const seen = new Set<string>();
      for (const e of entries) {
        if (seen.has(e.type)) continue; // só a última de cada tipo
        seen.add(e.type);
        const left = e.nextDueKm! - v.odometer;
        if (left <= 1000) alerts.push({ vehicleId: v.id, type: e.type, nextDueKm: e.nextDueKm!, kmLeft: left });
      }
    }
    return { items: alerts };
  });
}
