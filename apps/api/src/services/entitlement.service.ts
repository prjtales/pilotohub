import { prisma } from '../lib/prisma';
import { env } from '../config/env';

export const APP_SLUG = 'pilotohub';

export interface Access {
  allowed: boolean;
  status: string;
  reason?: 'TRIAL_EXPIRED' | 'SUSPENDED' | 'CANCELED' | 'TENANT_NOT_FOUND';
  trialEndsAt: Date | null;
  daysLeft: number | null;
}

const cache = new Map<string, { at: number; active: boolean | null }>();
const TTL = 5 * 60 * 1000;

/** Consulta o Hub (fonte da verdade) com cache de 5 min. null = Hub indisponivel/nao configurado. */
async function hubEntitlement(tenantId: string): Promise<boolean | null> {
  if (!env.HUB_API_URL || !env.HUB_API_KEY) return null;
  const hit = cache.get(tenantId);
  if (hit && Date.now() - hit.at < TTL) return hit.active;
  let active: boolean | null = null;
  try {
    const res = await fetch(`${env.HUB_API_URL}/internal/v1/entitlements/${tenantId}/${APP_SLUG}`, {
      headers: { 'x-syntera-api-key': env.HUB_API_KEY },
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      // ⚠ formato exato da resposta do Hub a confirmar; aceitamos active:boolean ou status textual.
      const j = (await res.json()) as { active?: boolean; status?: string };
      active = typeof j.active === 'boolean' ? j.active : ['active', 'trialing'].includes(String(j.status));
    }
  } catch {
    active = null;
  }
  cache.set(tenantId, { at: Date.now(), active });
  return active;
}

export function clearEntitlementCache(tenantId?: string) {
  if (tenantId) cache.delete(tenantId);
  else cache.clear();
}

export async function getAccess(tenantId: string): Promise<Access> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant) return { allowed: false, status: 'NONE', reason: 'TENANT_NOT_FOUND', trialEndsAt: null, daysLeft: null };

  const daysLeft = tenant.trialEndsAt ? Math.ceil((tenant.trialEndsAt.getTime() - Date.now()) / 86400000) : null;
  const base = { status: tenant.status, trialEndsAt: tenant.trialEndsAt, daysLeft };

  if (tenant.status === 'SUSPENDED') return { ...base, allowed: false, reason: 'SUSPENDED' };
  if (tenant.status === 'CANCELED') return { ...base, allowed: false, reason: 'CANCELED' };

  const hub = await hubEntitlement(tenantId);
  if (hub === false) return { ...base, allowed: false, reason: 'SUSPENDED' };

  if (tenant.status === 'ACTIVE') return { ...base, allowed: true };
  // TRIAL
  if (tenant.trialEndsAt && tenant.trialEndsAt.getTime() > Date.now()) return { ...base, allowed: true };
  return { ...base, allowed: false, reason: 'TRIAL_EXPIRED' };
}
