/** Origem pública do web (primeiro valor de WEB_ORIGIN) e redirect_uri cadastrada no client do Hub. */
export function webOrigin() {
  return (process.env.WEB_ORIGIN ?? 'http://localhost:3250').split(',')[0].trim().replace(/\/+$/, '');
}

export function ssoRedirectUri() {
  return `${webOrigin()}/sso/callback`;
}
