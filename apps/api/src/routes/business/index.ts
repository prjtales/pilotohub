import type { FastifyInstance } from 'fastify';
import { vehicleRoutes } from './vehicles';
import { financeRoutes } from './finance';
import { rideRoutes } from './rides';
import { insightRoutes } from './insights';
import { billingRoutes } from './billing';
import { adminAiRoutes } from './admin-ai';

/** Rotas de negócio: todas exigem login + trial vigente/assinatura (402 caso contrário). */
export async function businessRoutes(app: FastifyInstance) {
  await app.register(vehicleRoutes);
  await app.register(financeRoutes);
  await app.register(rideRoutes);
  await app.register(insightRoutes);
  await app.register(billingRoutes);
  await app.register(adminAiRoutes);
}
