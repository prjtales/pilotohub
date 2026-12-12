'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { authConfigAction, loginAction } from '@/app/actions';
import { Button, Field, GlassCard, Input, Kicker, Notice } from '@/components/ui';
import { Icon } from '@/components/ui/icons';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [blockedFor, setBlockedFor] = useState(0);

  const [cfg, setCfg] = useState<{ ssoEnabled: boolean; ownerLocalLogin: boolean; signup: boolean; portalUrl: string | null } | null>(null);

  useEffect(() => {
    authConfigAction().then(setCfg);
    const erro = new URLSearchParams(window.location.search).get('erro');
    if (erro === 'conta') setError('Sua conta ainda não foi liberada neste app. Contrate o PilotoHub pelo SynteraHub.');
    else if (erro) setError('Não foi possível entrar pelo SynteraHub. Tente novamente.');
  }, []);

  useEffect(() => {
    if (blockedFor <= 0) return;
    const t = setInterval(() => setBlockedFor((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [blockedFor]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const r = await loginAction(email, password);
    setBusy(false);
    if (r.status === 200) return router.replace('/dashboard');
    const d = r.data as { message?: string; remainingAttempts?: number; blocked?: boolean; secondsUntilUnblock?: number };
    if (d.blocked) setBlockedFor(d.secondsUntilUnblock ?? 60);
    setError(d.blocked ? 'Acesso bloqueado por tentativas incorretas.' : `${d.message ?? 'Não foi possível entrar.'}${d.remainingAttempts !== undefined ? ` Restam ${d.remainingAttempts} tentativa(s).` : ''}`);
  }

  return (
    <main className="halo grid min-h-screen place-items-center px-4">
      <GlassCard className="w-full max-w-md p-7">
        <div className="mb-6 flex items-center gap-2.5">
          <span className="grid h-10 w-10 place-items-center rounded-[12px] bg-[var(--bg-card)] text-[var(--accent)]"><Icon name="car" /></span>
          <span className="font-display text-xl font-semibold text-[var(--text-primary)]">Piloto<span className="text-[var(--accent)]">Hub</span></span>
        </div>
        <Kicker>Entrar</Kicker>
        <h1 className="mb-1 text-[28px] leading-tight tracking-[-0.025em]">Saiba quanto <span style={{ color: 'var(--accent)' }}>sobra</span> de verdade.</h1>
        <p className="mb-5 text-sm">Ganhos, custos do carro e o veredito de cada corrida.</p>
        {cfg?.ssoEnabled && (
          <>
            <a href="/sso/start" className="mb-1 flex min-h-11 w-full items-center justify-center rounded-full bg-[var(--accent)] px-5 text-sm font-medium text-white transition-opacity hover:opacity-90">Entrar com SynteraHub</a>
            <p className="mb-4 text-center text-xs text-[var(--text-muted)]">Titular da conta: use o mesmo acesso do SynteraHub.</p>
            <div className="mb-4 flex items-center gap-3 text-xs text-[var(--text-muted)]"><span className="h-px flex-1 bg-[var(--border)]" />{cfg.ownerLocalLogin ? 'ou e-mail e senha' : 'usuário da empresa'}<span className="h-px flex-1 bg-[var(--border)]" /></div>
          </>
        )}
        <form onSubmit={submit} className="space-y-4">
          <Field label="E-mail"><Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Senha"><Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          {error && <Notice tone="danger">{error}{blockedFor > 0 && ` Tente novamente em ${blockedFor}s.`}</Notice>}
          <Button type="submit" disabled={busy || blockedFor > 0} className="w-full">{blockedFor > 0 ? `Aguarde ${blockedFor}s` : busy ? 'Entrando…' : 'Entrar'}</Button>
        </form>
        {cfg?.signup ? (
          <p className="mt-5 text-center text-sm">Ainda não tem conta? <Link href="/cadastro" className="text-[var(--accent)] underline">Criar conta (dev)</Link></p>
        ) : cfg?.portalUrl ? (
          <p className="mt-5 text-center text-sm">Ainda não é cliente? <a href={cfg.portalUrl} className="text-[var(--accent)] underline">Contratar pelo SynteraHub</a></p>
        ) : null}
      </GlassCard>
    </main>
  );
}
