import { NextResponse, type NextRequest } from 'next/server';
import { ssoExchangeAction } from '@/app/actions';
import { SSO_COOKIE } from '@/lib/constants';
import { ssoRedirectUri, webOrigin } from '@/lib/sso';

export async function GET(req: NextRequest) {
  const origin = webOrigin();
  const fail = (code: string) => {
    const res = NextResponse.redirect(`${origin}/login?erro=${code}`);
    res.cookies.delete({ name: SSO_COOKIE, path: '/sso' });
    return res;
  };

  const code = req.nextUrl.searchParams.get('code');
  const state = req.nextUrl.searchParams.get('state');
  let saved: { state?: string; verifier?: string } = {};
  try { saved = JSON.parse(req.cookies.get(SSO_COOKIE)?.value ?? '{}'); } catch { /* cookie inválido */ }
  if (!code || !state || !saved.verifier || saved.state !== state) return fail('sso');

  const r = await ssoExchangeAction(code, saved.verifier, ssoRedirectUri());
  if (r.status !== 200) return fail((r.data as { error?: string }).error === 'NOT_PROVISIONED' ? 'conta' : 'sso');

  const res = NextResponse.redirect(`${origin}/dashboard`);
  res.cookies.delete({ name: SSO_COOKIE, path: '/sso' });
  return res;
}
