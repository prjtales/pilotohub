import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { buildPixPayload } from '@pilotohub/shared';
import { prisma, num } from '../../lib/prisma';
import { AppError } from '../../lib/errors';
import { isValidCnpj, isValidCpf, onlyDigits } from '@pilotohub/shared';

const opt = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);

const customerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: opt(30),
  email: z.string().trim().toLowerCase().email().max(160).optional().nullable().or(z.literal('')).transform((v) => v || null),
  document: opt(20),
  notes: opt(500),
});

const pixSchema = z.object({
  pixKey: z.string().trim().min(3).max(120),
  pixHolderName: z.string().trim().min(2).max(60),
  pixCity: z.string().trim().min(2).max(40),
});

const invoiceSchema = z.object({
  customerId: z.string().min(1),
  tripIds: z.array(z.string().min(1)).min(1).max(200),
  dueDate: z.coerce.date().optional().nullable(),
  notes: opt(500),
});

type TenantPix = { pixKey: string | null; pixHolderName: string | null; pixCity: string | null; name: string };

function pixFor(t: TenantPix, number: number, total: number): string | null {
  if (!t.pixKey) return null;
  return buildPixPayload({
    key: t.pixKey,
    name: t.pixHolderName || t.name,
    city: t.pixCity || 'BRASIL',
    amount: total,
    txid: `PH${String(number).padStart(6, '0')}`,
  });
}

export async function billingRoutes(app: FastifyInstance) {
  const pre = { preHandler: [app.requireAccess] };
  const idParam = z.object({ id: z.string().min(1) });

  const ownCustomer = async (tenantId: string, id: string) => {
    const c = await prisma.customer.findFirst({ where: { id, tenantId } });
    if (!c) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Cliente não encontrado.');
    return c;
  };

  // ---------- clientes
  app.get('/customers', pre, async (req) => {
    const { q, all } = z.object({ q: z.string().max(100).optional(), all: z.enum(['1']).optional() }).parse(req.query);
    const tenantId = req.user.tenantId;
    const customers = await prisma.customer.findMany({
      where: { tenantId, ...(all ? {} : { active: true }), ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}) },
      orderBy: { name: 'asc' },
      take: 500,
    });
    // valor ainda não faturado (corridas particulares sem fatura) por cliente
    const pending = await prisma.trip.groupBy({
      by: ['customerId'],
      where: { tenantId, customerId: { in: customers.map((c) => c.id) }, invoiceId: null },
      _sum: { amount: true },
      _count: true,
    });
    const map = new Map(pending.map((p) => [p.customerId, { count: p._count, amount: num(p._sum.amount) }]));
    return { items: customers.map((c) => ({ ...c, pending: map.get(c.id) ?? { count: 0, amount: 0 } })) };
  });

  // corridas do cliente ainda não faturadas (base para emitir fatura)
  app.get('/customers/:id/unbilled-trips', pre, async (req) => {
    const { id } = idParam.parse(req.params);
    await ownCustomer(req.user.tenantId, id);
    const items = await prisma.trip.findMany({ where: { tenantId: req.user.tenantId, customerId: id, invoiceId: null }, orderBy: { startedAt: 'asc' }, take: 500 });
    return { items };
  });

  const validateDoc = (doc: string | null) => {
    if (!doc) return null;
    const d = onlyDigits(doc);
    if (!(d.length === 11 ? isValidCpf(d) : d.length === 14 ? isValidCnpj(d) : false)) throw new AppError(400, 'INVALID_DOCUMENT', 'CPF/CNPJ inválido.');
    return d;
  };

  app.post('/customers', pre, async (req, reply) => {
    const b = customerSchema.parse(req.body);
    const row = await prisma.customer.create({ data: { ...b, document: validateDoc(b.document), tenantId: req.user.tenantId } });
    return reply.status(201).send(row);
  });
  app.put('/customers/:id', pre, async (req) => {
    const { id } = idParam.parse(req.params);
    await ownCustomer(req.user.tenantId, id);
    const b = customerSchema.extend({ active: z.boolean().optional() }).parse(req.body);
    return prisma.customer.update({ where: { id }, data: { ...b, document: validateDoc(b.document) } });
  });
  app.delete('/customers/:id', pre, async (req) => {
    const { id } = idParam.parse(req.params);
    await ownCustomer(req.user.tenantId, id);
    const used = (await prisma.invoice.count({ where: { customerId: id } })) + (await prisma.trip.count({ where: { customerId: id } }));
    if (used) {
      // tem histórico: apenas inativa para não perder faturas/corridas
      await prisma.customer.update({ where: { id }, data: { active: false } });
      return { ok: true, archived: true };
    }
    await prisma.customer.delete({ where: { id } });
    return { ok: true, archived: false };
  });

  // ---------- chave Pix do motorista
  app.get('/pix-settings', pre, async (req) => {
    const t = await prisma.tenant.findUnique({ where: { id: req.user.tenantId } });
    return { pixKey: t?.pixKey ?? '', pixHolderName: t?.pixHolderName ?? t?.name ?? '', pixCity: t?.pixCity ?? '', configured: !!t?.pixKey };
  });
  app.put('/pix-settings', pre, async (req) => {
    const b = pixSchema.parse(req.body);
    await prisma.tenant.update({ where: { id: req.user.tenantId }, data: b });
    // valida que o BR Code é gerável com os dados informados
    buildPixPayload({ key: b.pixKey, name: b.pixHolderName, city: b.pixCity, amount: 1 });
    return { ...b, configured: true };
  });

  // ---------- faturas
  app.get('/invoices', pre, async (req) => {
    const q = z.object({ status: z.enum(['OPEN', 'PAID', 'CANCELED']).optional(), customerId: z.string().optional() }).parse(req.query);
    const items = await prisma.invoice.findMany({
      where: { tenantId: req.user.tenantId, ...(q.status ? { status: q.status } : {}), ...(q.customerId ? { customerId: q.customerId } : {}) },
      orderBy: { number: 'desc' },
      take: 300,
      include: { customer: { select: { name: true } }, _count: { select: { trips: true } } },
    });
    const open = items.filter((i) => i.status === 'OPEN').reduce((a, i) => a + num(i.total), 0);
    const paid = items.filter((i) => i.status === 'PAID').reduce((a, i) => a + num(i.total), 0);
    return { items, totals: { open: Math.round(open * 100) / 100, paid: Math.round(paid * 100) / 100 } };
  });

  const loadInvoice = async (tenantId: string, id: string) => {
    const inv = await prisma.invoice.findFirst({
      where: { id, tenantId },
      include: { customer: true, trips: { orderBy: { startedAt: 'asc' } } },
    });
    if (!inv) throw new AppError(404, 'NOT_FOUND', 'Fatura não encontrada.');
    return inv;
  };

  app.get('/invoices/:id', pre, async (req) => {
    const { id } = idParam.parse(req.params);
    const inv = await loadInvoice(req.user.tenantId, id);
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: req.user.tenantId } });
    return { ...inv, pixPayload: inv.status === 'OPEN' ? pixFor(t, inv.number, num(inv.total)) : null };
  });

  app.post('/invoices', pre, async (req, reply) => {
    const tenantId = req.user.tenantId;
    const b = invoiceSchema.parse(req.body);
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    if (!tenant.pixKey) throw new AppError(400, 'PIX_NOT_CONFIGURED', 'Cadastre sua chave Pix antes de emitir faturas.');
    await ownCustomer(tenantId, b.customerId);

    const ids = [...new Set(b.tripIds)];
    const trips = await prisma.trip.findMany({ where: { id: { in: ids }, tenantId, customerId: b.customerId, app: 'PARTICULAR', invoiceId: null } });
    if (trips.length !== ids.length) {
      throw new AppError(400, 'INVALID_TRIPS', 'Algumas corridas não existem, não são deste cliente ou já foram faturadas.');
    }
    const total = Math.round(trips.reduce((a, t) => a + num(t.amount), 0) * 100) / 100;
    if (total <= 0) throw new AppError(400, 'ZERO_TOTAL', 'O total da fatura precisa ser maior que zero.');

    // número sequencial por motorista; repete se duas emissões colidirem
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const inv = await prisma.$transaction(async (tx) => {
          const last = await tx.invoice.aggregate({ where: { tenantId }, _max: { number: true } });
          const created = await tx.invoice.create({
            data: {
              tenantId,
              customerId: b.customerId,
              number: (last._max.number ?? 0) + 1,
              total,
              dueDate: b.dueDate ?? null,
              notes: b.notes ?? null,
              publicToken: randomBytes(24).toString('base64url'),
            },
          });
          await tx.trip.updateMany({ where: { id: { in: ids }, tenantId }, data: { invoiceId: created.id } });
          return created;
        });
        return reply.status(201).send({ ...inv, pixPayload: pixFor(tenant, inv.number, total) });
      } catch (e) {
        if ((e as { code?: string }).code !== 'P2002' || attempt === 2) throw e;
      }
    }
  });

  app.post('/invoices/:id/pay', pre, async (req) => {
    const { id } = idParam.parse(req.params);
    const inv = await loadInvoice(req.user.tenantId, id);
    if (inv.status !== 'OPEN') throw new AppError(409, 'INVALID_STATE', 'Só faturas em aberto podem ser marcadas como pagas.');
    return prisma.invoice.update({ where: { id }, data: { status: 'PAID', paidAt: new Date() } });
  });

  app.post('/invoices/:id/cancel', pre, async (req) => {
    const { id } = idParam.parse(req.params);
    const inv = await loadInvoice(req.user.tenantId, id);
    if (inv.status !== 'OPEN') throw new AppError(409, 'INVALID_STATE', 'Só faturas em aberto podem ser canceladas.');
    // libera as corridas para serem faturadas de novo
    await prisma.$transaction([
      prisma.trip.updateMany({ where: { invoiceId: id, tenantId: req.user.tenantId }, data: { invoiceId: null } }),
      prisma.invoice.update({ where: { id }, data: { status: 'CANCELED' } }),
    ]);
    return { ok: true };
  });
}

/** Página pública da fatura (link enviado ao cliente). Sem login; o token é longo e imprevisível. */
export async function publicInvoiceRoutes(app: FastifyInstance) {
  app.get('/public/invoices/:token', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const { token } = z.object({ token: z.string().min(20).max(80) }).parse(req.params);
    const inv = await prisma.invoice.findUnique({ where: { publicToken: token }, include: { customer: { select: { name: true } }, trips: { orderBy: { startedAt: 'asc' } } } });
    if (!inv) throw new AppError(404, 'NOT_FOUND', 'Fatura não encontrada.');
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: inv.tenantId } });
    return {
      number: inv.number,
      status: inv.status,
      total: num(inv.total),
      dueDate: inv.dueDate,
      paidAt: inv.paidAt,
      notes: inv.notes,
      issuer: t.pixHolderName || t.name,
      customer: inv.customer.name,
      items: inv.trips.map((x) => ({ date: x.startedAt, km: num(x.km), minutes: x.minutes, amount: num(x.amount) })),
      pixPayload: inv.status === 'OPEN' ? pixFor(t, inv.number, num(inv.total)) : null,
    };
  });
}
