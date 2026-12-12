import { Prisma, PrismaClient } from '@prisma/client';

// Decimal -> number no JSON de resposta
(Prisma.Decimal.prototype as unknown as { toJSON: () => number }).toJSON = function (this: Prisma.Decimal) {
  return this.toNumber();
};

export const prisma = new PrismaClient();
export const num = (v: Prisma.Decimal | number | null | undefined): number => (v == null ? 0 : Number(v));
