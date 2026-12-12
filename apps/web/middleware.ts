import { NextResponse, type NextRequest } from 'next/server';
import { ADMIN_COOKIE, USER_COOKIE } from '@/lib/constants';

const PUBLIC = ['/login', '/cadastro'];
const ADMIN_PUBLIC = ['/admin/login', '/admin/otp'];

// Proteção de rotas (presença do cookie). A validação real do JWT é feita pela API em cada chamada.
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith('/admin')) {
    if (ADMIN_PUBLIC.includes(pathname)) return NextResponse.next();
    if (!req.cookies.get(ADMIN_COOKIE)?.value) return NextResponse.redirect(new URL('/admin/login', req.url));
    return NextResponse.next();
  }
  // página pública da fatura (link enviado ao cliente, sem login)
  if (pathname.startsWith('/fatura/')) return NextResponse.next();
  // fluxo SSO (início e retorno do Hub): públicos, a sessão nasce no callback
  if (pathname.startsWith('/sso/')) return NextResponse.next();
  if (pathname === '/') return NextResponse.redirect(new URL(req.cookies.get(USER_COOKIE)?.value ? '/dashboard' : '/login', req.url));
  if (PUBLIC.includes(pathname)) {
    if (req.cookies.get(USER_COOKIE)?.value) return NextResponse.redirect(new URL('/dashboard', req.url));
    return NextResponse.next();
  }
  if (!req.cookies.get(USER_COOKIE)?.value) return NextResponse.redirect(new URL('/login', req.url));
  return NextResponse.next();
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|icon.svg).*)'] };
