'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { authConfigAction, registerAction } from '@/app/actions';
import { Button, Field, GlassCard, Input, Kicker, Notice, Select } from '@/components/ui';

export default function CadastroPage() {
  const router = useRouter();
  const [f, setF] = useState({ name: '', email: '', password: '', cpf: '', phone: '', accountType: 'individual' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Cadastro local só existe em dev/hml; em prd as contas nascem pelo SynteraHub.
  useEffect(() => { authConfigAction().then((c) => { if (!c.signup) router.replace('/login'); }); }, [router]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const r = await registerAction({ ...f, cpf: f.cpf || undefined, phone: f.phone || undefined });
    setBusy(false);
    if (r.status === 201 || r.status === 200) return router.replace('/dashboard');
    const d = r.data as { message?: string; issues?: { message: string }[] };
    setError(d.issues?.map((i) => i.message).join('; ') ?? d.message ?? 'Não foi possível criar a conta.');
  }

  return (
    <main className="halo grid min-h-screen place-items-center px-4 py-8">
      <GlassCard className="w-full max-w-md p-7">
        <Kicker>Criar conta</Kicker>
        <h1 className="mb-1 text-[28px] leading-tight tracking-[-0.025em]">15 dias grátis, sem cartão.</h1>
        <p className="mb-5 text-sm">Comece a controlar ganhos e custos hoje.</p>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Tipo de conta" hint="Somente dev/hml — em produção vem do SynteraHub."><Select value={f.accountType} onChange={set('accountType')}><option value="individual">Pessoa física</option><option value="company">Pessoa jurídica</option></Select></Field>
          <Field label="Nome completo"><Input required minLength={2} value={f.name} onChange={set('name')} autoComplete="name" /></Field>
          <Field label="E-mail" hint="Não poderá ser alterado depois."><Input type="email" required value={f.email} onChange={set('email')} autoComplete="email" /></Field>
          <Field label="CPF (opcional)" hint="Não poderá ser alterado depois."><Input inputMode="numeric" value={f.cpf} onChange={set('cpf')} placeholder="000.000.000-00" /></Field>
          <Field label="WhatsApp (opcional)"><Input inputMode="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" /></Field>
          <Field label="Senha" hint="Mínimo 8 caracteres."><Input type="password" required minLength={8} value={f.password} onChange={set('password')} autoComplete="new-password" /></Field>
          {error && <Notice tone="danger">{error}</Notice>}
          <Button type="submit" disabled={busy} className="w-full">{busy ? 'Criando…' : 'Criar conta'}</Button>
        </form>
        <p className="mt-5 text-center text-sm">Já tem conta? <Link href="/login" className="text-[var(--accent)] underline">Entrar</Link></p>
      </GlassCard>
    </main>
  );
}
