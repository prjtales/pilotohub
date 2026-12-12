import { createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { SSO_COOKIE } from '@/lib/constants';
import { ssoRedirectUri, webOrigin } from '@/lib/sso';

const b64u = (b: Buffer) => b.toString('base64url');

// Inicia o Authorization Code + PKCE contra o IdP do Hub.
export async function GET() {
  const issuer = (process.env.HUB_OIDC_ISSUER ?? '').replace(/\/+$/, '');
  const origin = webOrigin();
  if (!issuer) return NextResponse.redirect(`${origin}/login?erro=sso`);

  const verifier = b64u(randomBytes(48));
  const state = b64u(randomBytes(24));
  const url = new URL(`${issuer}/authorize`);
  url.searchParams.set('client_id', process.env.HUB_OIDC_CLIENT_ID || 'pilotohub');
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid profile email');
  url.searchParams.set('redirect_uri', ssoRedirectUri());
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', b64u(createHash('sha256').update(verifier).digest()));
  url.searchParams.set('code_challenge_method', 'S256');

  const res = NextResponse.redirect(url);
  res.cookies.set(SSO_COOKIE, JSON.stringify({ state, verifier }), {
    httpOnly: true, sameSite: 'lax', secure: process.env.APP_ENV === 'prd', path: '/sso', maxAge: 600,
  });
  return res;
}
