'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ADMIN_COOKIE, USER_COOKIE } from '@/lib/constants';

const API = process.env.API_URL || 'http://localhost:3251';
const isProd = process.env.APP_ENV === 'prd';

export interface ApiResult<T = unknown> {
  status: number;
  data: T;
}

async function request(method: string, path: string, body: unknown, token?: string): Promise<ApiResult> {
  if (!path.startsWith('/') || path.includes('..')) return { status: 400, data: { error: 'BAD_PATH' } };
  try {
    // Fastify recusa "content-type: application/json" com corpo vazio: só enviamos o header quando há corpo
    const hasBody = method !== 'GET' && method !== 'DELETE';
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { ...(hasBody ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: hasBody ? JSON.stringify(body ?? {}) : undefined,
      cache: 'no-store',
    });
    const type = res.headers.get('content-type') ?? '';
    if (type.includes('application/pdf')) {
      const buf = Buffer.from(await res.arrayBuffer());
      return { status: res.status, data: { pdfBase64: buf.toString('base64') } };
    }
    const text = await res.text();
    return { status: res.status, data: text ? JSON.parse(text) : {} };
  } catch {
    return { status: 503, data: { error: 'API_UNAVAILABLE', message: 'Não foi possível falar com o servidor.' } };
  }
}

/** Chamada autenticada do usuário. O token fica em cookie httpOnly — nunca no JS do navegador. */
export async function apiCall(method: string, path: string, body?: unknown): Promise<ApiResult> {
  if (path.startsWith('/admin') || path.startsWith('/internal')) return { status: 403, data: { error: 'FORBIDDEN' } };
  const token = (await cookies()).get(USER_COOKIE)?.value;
  const r = await request(method, path, body, token);
  if (r.status === 401) (await cookies()).delete(USER_COOKIE);
  return r;
}

export async function adminCall(method: string, path: string, body?: unknown): Promise<ApiResult> {
  if (!path.startsWith('/admin')) return { status: 403, data: { error: 'FORBIDDEN' } };
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const r = await request(method, path, body, token);
  if (r.status === 401) (await cookies()).delete(ADMIN_COOKIE);
  return r;
}

async function setUserCookie(token: string) {
  (await cookies()).set(USER_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: isProd, path: '/', maxAge: 7 * 86400 });
}

export async function loginAction(email: string, password: string): Promise<ApiResult> {
  const r = await request('POST', '/auth/login', { email, password });
  if (r.status === 200) await setUserCookie((r.data as { token: string }).token);
  return { status: r.status, data: r.status === 200 ? {} : r.data };
}

export async function registerAction(input: { name: string; email: string; password: string; cpf?: string; phone?: string; accountType?: string }): Promise<ApiResult> {
  const r = await request('POST', '/auth/register', input);
  if (r.status === 201) await setUserCookie((r.data as { token: string }).token);
  return { status: r.status, data: r.status === 201 ? {} : r.data };
}

export async function authConfigAction(): Promise<{ ssoEnabled: boolean; ownerLocalLogin: boolean; signup: boolean; portalUrl: string | null }> {
  const r = await request('GET', '/auth/config', undefined);
  return r.status === 200
    ? (r.data as never)
    : { ssoEnabled: false, ownerLocalLogin: true, signup: false, portalUrl: null };
}

/** Conclui o SSO: troca o code do Hub por sessão do PilotoHub (cookie httpOnly). */
export async function ssoExchangeAction(code: string, codeVerifier: string, redirectUri: string): Promise<ApiResult> {
  const r = await request('POST', '/auth/sso/exchange', { code, codeVerifier, redirectUri });
  if (r.status === 200) await setUserCookie((r.data as { token: string }).token);
  return { status: r.status, data: r.status === 200 ? {} : r.data };
}

export async function logoutAction() {
  (await cookies()).delete(USER_COOKIE);
  redirect('/login');
}

// ---- admin (MFA em duas etapas)
export async function adminTokenAction(token: string): Promise<ApiResult> {
  const r = await request('POST', '/admin/auth/token', { token });
  // dev: a API ja devolve a sessao (sem OTP); hml/prd devolvem challengeId para a etapa 2
  const d = r.data as { token?: string };
  if (r.status === 200 && d.token) {
    (await cookies()).set(ADMIN_COOKIE, d.token, { httpOnly: true, sameSite: 'strict', secure: isProd, path: '/', maxAge: 86400 });
    return { status: 200, data: { done: true } };
  }
  return r;
}
export async function adminOtpAction(challengeId: string, code: string): Promise<ApiResult> {
  const r = await request('POST', '/admin/auth/otp', { challengeId, code });
  if (r.status === 200) {
    (await cookies()).set(ADMIN_COOKIE, (r.data as { token: string }).token, { httpOnly: true, sameSite: 'strict', secure: isProd, path: '/', maxAge: 86400 });
    return { status: 200, data: {} };
  }
  return r;
}
export async function adminLogoutAction() {
  (await cookies()).delete(ADMIN_COOKIE);
  redirect('/admin/login');
}
