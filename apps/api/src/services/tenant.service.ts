import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';

export const DEFAULT_CATEGORIES: { name: string; kind: 'INCOME' | 'EXPENSE' }[] = [
  { name: 'Corridas', kind: 'INCOME' },
  { name: 'Gorjeta', kind: 'INCOME' },
  { name: 'Bônus', kind: 'INCOME' },
  { name: 'Combustível', kind: 'EXPENSE' },
  { name: 'Manutenção', kind: 'EXPENSE' },
  { name: 'Aluguel do carro', kind: 'EXPENSE' },
  { name: 'Seguro', kind: 'EXPENSE' },
  { name: 'Alimentação', kind: 'EXPENSE' },
  { name: 'Lavagem', kind: 'EXPENSE' },
  { name: 'Pedágio e estacionamento', kind: 'EXPENSE' },
  { name: 'Outros', kind: 'EXPENSE' },
];

/** Dados iniciais de um tenant novo (idempotente). */
export async function seedTenantDefaults(tx: Prisma.TransactionClient, tenantId: string): Promise<void> {
  await tx.category.createMany({
    data: DEFAULT_CATEGORIES.map((c) => ({ ...c, tenantId })),
    skipDuplicates: true,
  });
  await tx.copilotSettings.upsert({ where: { tenantId }, create: { tenantId }, update: {} });
}

export function trialEnd(): Date {
  return new Date(Date.now() + env.TRIAL_DAYS * 86400000);
}

/** Apaga TODOS os dados do tenant (purge LGPD). */
export async function purgeTenant(tenantId: string): Promise<void> {
  await prisma.$transaction([
    prisma.transaction.deleteMany({ where: { tenantId } }),
    prisma.category.deleteMany({ where: { tenantId } }),
    prisma.trip.deleteMany({ where: { tenantId } }),
    prisma.invoice.deleteMany({ where: { tenantId } }),
    prisma.customer.deleteMany({ where: { tenantId } }),
    prisma.shift.deleteMany({ where: { tenantId } }),
    prisma.goal.deleteMany({ where: { tenantId } }),
    prisma.fuelEntry.deleteMany({ where: { tenantId } }),
    prisma.maintenanceEntry.deleteMany({ where: { tenantId } }),
    prisma.fixedCost.deleteMany({ where: { tenantId } }),
    prisma.vehicleCostProfile.deleteMany({ where: { tenantId } }),
    prisma.vehicle.deleteMany({ where: { tenantId } }),
    prisma.copilotSettings.deleteMany({ where: { tenantId } }),
    prisma.aiAgent.deleteMany({ where: { tenantId } }),
    prisma.notification.deleteMany({ where: { tenantId } }),
    prisma.supportTicket.deleteMany({ where: { tenantId } }),
    prisma.importJob.deleteMany({ where: { tenantId } }),
    prisma.user.deleteMany({ where: { tenantId } }),
    prisma.tenant.deleteMany({ where: { id: tenantId } }),
    prisma.auditLog.create({ data: { tenantId, actor: 'hub', action: 'purge', detail: 'Dados do tenant apagados (LGPD)' } }),
  ]);
}
