'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useGet, useSend } from '@/hooks/use-api';
import { useTheme } from '@/hooks/use-theme';
import { logoutAction, adminLogoutAction } from '@/app/actions';
import { Icon } from './icons';
import { Notice } from '.';

export interface NavItem {
  href: string;
  label: string;
  icon: string;
  group?: string; // titulo da secao do menu (exibido quando muda em relacao ao item anterior)
}

export const USER_NAV: NavItem[] = [
  { href: '/dashboard', label: 'Início', icon: 'home' },
  { href: '/extrato', label: 'Extrato', icon: 'list' },
  { href: '/corridas', label: 'Corridas', icon: 'route' },
  { href: '/metas', label: 'Metas', icon: 'flag' },
  { href: '/copiloto', label: 'Copiloto', icon: 'gauge' },
  { href: '/corrida-particular', label: 'Corrida particular', icon: 'taxi' },
  { href: '/faturas', label: 'Faturas Pix', icon: 'receipt' },
  // Administração: cadastros, relatórios, assinatura e ajuda
  { href: '/clientes', label: 'Clientes', icon: 'users', group: 'Administração' },
  { href: '/veiculo', label: 'Veículo e custos', icon: 'car', group: 'Administração' },
  { href: '/recebimento', label: 'Chave Pix', icon: 'qr', group: 'Administração' },
  { href: '/relatorios', label: 'Relatórios', icon: 'chart', group: 'Administração' },
  { href: '/usuarios', label: 'Usuários', icon: 'users', group: 'Administração' }, // só titular de conta PJ
  { href: '/assinatura', label: 'Assinatura', icon: 'card', group: 'Administração' }, // só titular
  { href: '/ajuda', label: 'Ajuda e suporte', icon: 'help', group: 'Administração' },
];

export const ADMIN_NAV: NavItem[] = [
  { href: '/admin', label: 'Estatísticas', icon: 'chart' },
  { href: '/admin/usuarios', label: 'Usuários', icon: 'user' },
  { href: '/admin/ia', label: 'Agentes de IA', icon: 'spark' },
];

function ThemeButton() {
  const { theme, toggle } = useTheme();
  return (
    <button onClick={toggle} aria-label="Alternar tema claro ou escuro" className="grid min-h-11 min-w-11 place-items-center rounded-full border border-[var(--border)] text-[var(--text-secondary)] transition-colors duration-200 hover:bg-[var(--bg-mist)]">
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
    </button>
  );
}

interface Notif { id: string; kind: string; title: string; body: string; readAt: string | null }

function Bell() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { data } = useGet<{ items: Notif[]; unread: number }>('/notifications', { refetchInterval: 60_000 });
  const readAll = useSend('POST', '/notifications/read-all', ['/notifications']);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const c = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    window.addEventListener('keydown', h);
    window.addEventListener('mousedown', c);
    return () => {
      window.removeEventListener('keydown', h);
      window.removeEventListener('mousedown', c);
    };
  }, []);
  const tone = (k: string) => (k === 'danger' ? 'var(--danger)' : k === 'warning' ? 'var(--warning)' : 'var(--accent)');
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} aria-label={`Notificações${data?.unread ? `, ${data.unread} não lidas` : ''}`} aria-expanded={open} className="relative grid min-h-11 min-w-11 place-items-center rounded-full border border-[var(--border)] text-[var(--text-secondary)] transition-colors duration-200 hover:bg-[var(--bg-mist)]">
        <Icon name="bell" />
        {!!data?.unread && <span className="num absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--danger)] px-1 text-[10px] text-white">{data.unread}</span>}
      </button>
      {open && (
        <div className="glass absolute right-0 top-12 z-40 w-[min(92vw,22rem)] p-3" style={{ background: 'var(--bg-card)' }}>
          <div className="mb-2 flex items-center justify-between">
            <strong className="font-display text-sm text-[var(--text-primary)]">Pendências</strong>
            {!!data?.unread && <button onClick={() => readAll.mutate(undefined as never)} className="text-xs text-[var(--accent)] hover:underline">Marcar como lidas</button>}
          </div>
          {!data?.items.length && <p className="py-4 text-center text-sm text-[var(--text-muted)]">Nada pendente por aqui.</p>}
          <ul className="max-h-80 space-y-2 overflow-y-auto">
            {data?.items.map((n) => (
              <li key={n.id} className="rounded-[12px] border border-[var(--border)] p-3" style={{ borderLeft: `3px solid ${tone(n.kind)}`, opacity: n.readAt ? 0.65 : 1 }}>
                <div className="text-sm font-medium text-[var(--text-primary)]">{n.title}</div>
                <div className="text-xs text-[var(--text-muted)]">{n.body}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function Shell({ children, nav, admin = false, userName }: { children: ReactNode; nav: NavItem[]; admin?: boolean; userName?: string }) {
  const path = usePathname();
  const [drawer, setDrawer] = useState(false);
  const me = useGet<{ user: { name: string; role?: string }; accountType?: string; access: { allowed: boolean; reason?: string; status: string; daysLeft: number | null } }>(admin ? null : '/auth/me');
  userName = userName ?? me.data?.user?.name;
  if (!admin && me.data) {
    // Usuário extra (USER) não vê assinatura nem gestão de usuários; PF não tem usuários extras.
    const owner = me.data.user.role === 'OWNER';
    nav = nav.filter((i) => (i.href === '/assinatura' ? owner : i.href === '/usuarios' ? owner && me.data!.accountType === 'company' : true));
  } else if (!admin) {
    nav = nav.filter((i) => i.href !== '/usuarios' && i.href !== '/assinatura');
  }
  useEffect(() => setDrawer(false), [path]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const Sidebar = (
    <nav className="flex h-full flex-col gap-1 p-4" aria-label="Menu principal">
      <Link href={admin ? '/admin' : '/dashboard'} className="mb-5 flex items-center gap-2.5 px-2">
        <span className="grid h-9 w-9 place-items-center rounded-[12px] bg-[var(--bg-card)] text-[var(--accent)]"><Icon name="car" /></span>
        <span className="font-display text-[19px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">Piloto<span className="text-[var(--accent)]">Hub</span>{admin && <span className="ml-1 text-[11px] text-[var(--text-muted)]">admin</span>}</span>
      </Link>
      <div className="flex-1 space-y-0.5 overflow-y-auto">
        {nav.map((i, idx) => {
          const active = path === i.href || (i.href !== '/admin' && path.startsWith(i.href + '/'));
          const heading = i.group && i.group !== nav[idx - 1]?.group ? i.group : null;
          return (
            <div key={i.href}>
            {heading && <div className="px-3 pb-1 pt-4 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">{heading}</div>}
            <Link href={i.href} aria-current={active ? 'page' : undefined} className={`flex min-h-11 items-center gap-3 rounded-[12px] px-3 text-sm font-medium transition-colors duration-200 ${active ? 'bg-[var(--accent-mist)] text-[var(--accent)]' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-mist)]'}`}>
              <Icon name={i.icon} />
              {i.label}
            </Link>
            </div>
          );
        })}
      </div>
      <div className="mt-3 space-y-1 border-t border-[var(--border)] pt-3">
        {!admin && (
          <Link href="/conta" className="flex min-h-11 items-center gap-3 rounded-[12px] px-3 text-sm text-[var(--text-secondary)] transition-colors duration-200 hover:bg-[var(--bg-mist)]">
            <Icon name="user" />
            <span className="truncate">{userName ?? 'Minha conta'}</span>
          </Link>
        )}
        <form action={admin ? adminLogoutAction : logoutAction}>
          <button className="flex min-h-11 w-full items-center gap-3 rounded-[12px] px-3 text-sm text-[var(--text-muted)] transition-colors duration-200 hover:bg-[var(--bg-mist)]">
            <Icon name="logout" /> Sair
          </button>
        </form>
      </div>
    </nav>
  );

  const access = me.data?.access;
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[17rem_1fr]">
      <aside className="sticky top-0 hidden h-screen border-r border-[var(--border)] bg-[var(--bg-secondary)] lg:block">{Sidebar}</aside>
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden" onMouseDown={() => setDrawer(false)}>
          <div className="absolute inset-0 bg-black/60" />
          <aside className="absolute left-0 top-0 h-full w-72 max-w-[85vw] bg-[var(--bg-secondary)]" onMouseDown={(e) => e.stopPropagation()}>{Sidebar}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-glass)] px-4 py-2 backdrop-blur-md lg:px-8">
          <button onClick={() => setDrawer(true)} aria-label="Abrir menu" className="grid min-h-11 min-w-11 place-items-center rounded-full border border-[var(--border)] text-[var(--text-secondary)] lg:hidden"><Icon name="menu" /></button>
          <div className="flex-1" />
          <div className="flex items-center gap-2">
            {!admin && <Bell />}
            <ThemeButton />
          </div>
        </header>
        <main className="flex-1 px-4 py-6 lg:px-8">
          {access && !access.allowed && path !== '/assinatura' && path !== '/conta' && path !== '/ajuda' && (
            <div className="mb-5">
              <Notice tone="danger">
                {access.reason === 'TRIAL_EXPIRED' ? 'Seu período de teste terminou.' : 'Sua assinatura está inativa.'} <Link href="/assinatura" className="font-medium text-[var(--accent)] underline">Ver assinatura</Link>
              </Notice>
            </div>
          )}
          {children}
        </main>
        <footer className="border-t border-[var(--border)] px-4 py-4 text-center text-xs text-[var(--text-muted)] lg:px-8">Um produto SynteraHub · PilotoHub</footer>
      </div>
    </div>
  );
}
