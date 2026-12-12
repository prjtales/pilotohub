import fp from 'fastify-plugin';
import jwt from '@fastify/jwt';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { env } from '../config/env';
import { AppError } from '../lib/errors';
import { getAccess } from '../services/entitlement.service';

export interface JwtPayload {
  kind: 'user' | 'admin';
  tenantId: string;
  userId: string;
  role: 'OWNER' | 'USER' | 'super-admin';
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: JwtPayload;
    user: JwtPayload;
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    authenticateAdmin: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireAccess: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

export default fp(async (app) => {
  await app.register(jwt, { secret: env.JWT_SECRET });

  app.decorate('authenticate', async (req: FastifyRequest) => {
    try {
      await req.jwtVerify();
    } catch {
      throw new AppError(401, 'UNAUTHORIZED', 'Sessão inválida ou expirada.');
    }
    if (req.user.kind !== 'user') throw new AppError(401, 'UNAUTHORIZED', 'Sessão inválida.');
  });

  app.decorate('authenticateAdmin', async (req: FastifyRequest) => {
    try {
      await req.jwtVerify();
    } catch {
      throw new AppError(401, 'UNAUTHORIZED', 'Sessão admin inválida ou expirada.');
    }
    if (req.user.kind !== 'admin' || req.user.role !== 'super-admin') {
      throw new AppError(401, 'UNAUTHORIZED', 'Sessão admin inválida.');
    }
  });

  /** Rotas de negócio: exige trial vigente ou assinatura ativa (entitlement). */
  app.decorate('requireAccess', async (req: FastifyRequest) => {
    await app.authenticate(req, undefined as never);
    const access = await getAccess(req.user.tenantId);
    if (!access.allowed) {
      throw new AppError(402, 'SUBSCRIPTION_REQUIRED', 'Assinatura necessária para continuar.', {
        reason: access.reason,
      });
    }
  });
});
