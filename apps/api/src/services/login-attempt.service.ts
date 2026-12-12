import { prisma } from '../lib/prisma';
import { AppError } from '../lib/errors';

export const MAX_ATTEMPTS = 3;

/** Lança 429 se o identificador estiver bloqueado. Zera o contador se o bloqueio expirou. */
export async function checkLoginAttempt(identifier: string, blockSeconds = 60): Promise<void> {
  const row = await prisma.loginAttempt.findUnique({ where: { identifier } });
  if (!row?.blockedUntil) return;
  const left = Math.ceil((row.blockedUntil.getTime() - Date.now()) / 1000);
  if (left > 0) {
    throw new AppError(429, 'LOGIN_BLOCKED', 'Acesso bloqueado por tentativas incorretas.', {
      remainingAttempts: 0,
      blocked: true,
      secondsUntilUnblock: left,
    });
  }
  await prisma.loginAttempt.update({ where: { identifier }, data: { count: 0, blockedUntil: null } });
  void blockSeconds;
}

/** Registra falha; retorna tentativas restantes (0 = acabou de bloquear). */
export async function registerFailedAttempt(identifier: string, blockSeconds = 60): Promise<number> {
  const row = await prisma.loginAttempt.upsert({
    where: { identifier },
    create: { identifier, count: 1 },
    update: { count: { increment: 1 } },
  });
  if (row.count >= MAX_ATTEMPTS) {
    await prisma.loginAttempt.update({
      where: { identifier },
      data: { blockedUntil: new Date(Date.now() + blockSeconds * 1000) },
    });
    return 0;
  }
  return MAX_ATTEMPTS - row.count;
}

export async function clearAttempts(identifier: string): Promise<void> {
  await prisma.loginAttempt.deleteMany({ where: { identifier } });
}
