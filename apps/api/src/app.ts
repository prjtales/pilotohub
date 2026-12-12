import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import { env } from './config/env';
import { AppError } from './lib/errors';
import authPlugin from './plugins/auth';
import { authRoutes } from './routes/auth.routes';
import { hubRoutes } from './routes/hub.routes';
import { accountRoutes } from './routes/account.routes';
import { usersRoutes } from './routes/users.routes';
import { adminRoutes } from './routes/admin.routes';
import { businessRoutes } from './routes/business';
import { publicInvoiceRoutes } from './routes/business/billing';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: process.env.VITEST ? false : env.APP_ENV === 'prd' ? { level: 'error' } : { level: 'info' },
    bodyLimit: 2 * 1024 * 1024,
  });

  await app.register(helmet);
  await app.register(cors, { origin: env.WEB_ORIGIN.split(','), credentials: true });
  await app.register(rateLimit, { max: env.RATE_LIMIT_MAX, timeWindow: '1 minute' });
  await app.register(authPlugin);

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        message: 'Dados inválidos.',
        issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    if (err instanceof AppError) {
      return reply.status(err.status).send({ error: err.code, message: err.message, ...err.extra });
    }
    const e = err as { statusCode?: number; code?: string };
    if (e.statusCode && e.statusCode < 500) {
      return reply.status(e.statusCode).send({ error: e.code ?? 'BAD_REQUEST', message: 'Requisição inválida.' });
    }
    app.log.error(err);
    return reply.status(500).send({ error: 'INTERNAL_ERROR', message: 'Erro interno.' });
  });

  app.get('/health', async () => ({ ok: true, env: env.APP_ENV }));

  await app.register(authRoutes);
  await app.register(hubRoutes);
  await app.register(accountRoutes);
  await app.register(usersRoutes);
  await app.register(adminRoutes);
  await app.register(publicInvoiceRoutes);
  await app.register(businessRoutes);

  return app;
}
