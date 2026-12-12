import { prisma } from '../lib/prisma';
import { getAccess } from './entitlement.service';

export async function notify(tenantId: string, kind: 'info' | 'warning' | 'danger', title: string, body: string) {
  return prisma.notification.create({ data: { tenantId, kind, title, body } });
}

/** Notificacoes geradas pelo sistema (idempotentes por titulo+dia). Alimenta o sino. */
export async function syncSystemNotifications(tenantId: string): Promise<void> {
  const access = await getAccess(tenantId);
  const since = new Date(Date.now() - 86400000);
  const exists = async (title: string) =>
    (await prisma.notification.count({ where: { tenantId, title, createdAt: { gte: since } } })) > 0;

  if (access.status === 'TRIAL' && access.allowed && access.daysLeft !== null && access.daysLeft <= 3) {
    const title = 'Seu período de teste está acabando';
    if (!(await exists(title))) {
      await notify(tenantId, 'warning', title, `Restam ${access.daysLeft} dia(s). Assine para continuar usando.`);
    }
  }
  if (!access.allowed && access.reason === 'TRIAL_EXPIRED') {
    const title = 'Período de teste encerrado';
    if (!(await exists(title))) await notify(tenantId, 'danger', title, 'Assine para voltar a usar o PilotoHub.');
  }

  const vehicles = await prisma.vehicle.count({ where: { tenantId, active: true } });
  if (vehicles === 0) {
    const title = 'Cadastre seu veículo';
    if (!(await exists(title))) {
      await notify(tenantId, 'info', title, 'Sem o veículo não dá para calcular o custo por km nem o veredito do Copiloto.');
    }
  }
}
