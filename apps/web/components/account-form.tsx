'use client';

import { useEffect, useState } from 'react';
import { Button, Field, Input, Notice, Panel, Spinner } from '@/components/ui';
import { errorText, useGet, useSend } from '@/hooks/use-api';

interface Acc { name: string; email: string; phone: string | null; document: string | null; hasPassword: boolean }

export function AccountForm() {
  const acc = useGet<Acc>('/account');
  const [f, setF] = useState({ name: '', phone: '', currentPassword: '', newPassword: '', confirmPassword: '' });
  const save = useSend('PATCH', '/account', ['/account', '/auth/me']);
  const pwd = useSend('POST', '/account/password');
  const [msg, setMsg] = useState('');
  useEffect(() => { if (acc.data) setF((p) => ({ ...p, name: acc.data!.name, phone: acc.data!.phone ?? '' })); }, [acc.data]);
  if (acc.isLoading || !acc.data) return <Spinner />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    if (f.newPassword || f.currentPassword) {
      if (f.newPassword !== f.confirmPassword) return setMsg('A confirmação da nova senha não confere.');
      try { await pwd.mutateAsync({ currentPassword: f.currentPassword, newPassword: f.newPassword } as never); } catch { return; }
    }
    save.mutate({ name: f.name, phone: f.phone } as never, { onSuccess: () => { setMsg('Dados salvos.'); setF((p) => ({ ...p, currentPassword: '', newPassword: '', confirmPassword: '' })); } });
  }

  return (
    <Panel>
      <form onSubmit={submit} className="grid gap-4 md:grid-cols-2">
        <Field label="Nome completo"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="E-mail" locked><Input value={acc.data.email} disabled readOnly /></Field>
        <Field label="WhatsApp"><Input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="CPF" locked><Input value={acc.data.document ?? '—'} disabled readOnly /></Field>
        {acc.data.hasPassword ? (
          <div className="space-y-4 md:col-span-2">
            <div className="border-t border-[var(--border)] pt-4 text-xs text-[var(--text-muted)]">Alterar senha (deixe em branco para manter a atual)</div>
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Senha atual"><Input type="password" autoComplete="current-password" value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} /></Field>
              <Field label="Nova senha"><Input type="password" autoComplete="new-password" minLength={8} placeholder="Mínimo 8 caracteres" value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} /></Field>
              <Field label="Confirmar senha"><Input type="password" autoComplete="new-password" value={f.confirmPassword} onChange={(e) => setF({ ...f, confirmPassword: e.target.value })} /></Field>
            </div>
          </div>
        ) : (
          <p className="text-xs text-[var(--text-muted)] md:col-span-2">Seu acesso é feito pelo SynteraHub; a senha é gerenciada por lá.</p>
        )}
        <div className="space-y-3 md:col-span-2">
          {(save.error || pwd.error) && <Notice tone="danger">{errorText(save.error ?? pwd.error)}</Notice>}
          {msg && <Notice tone={msg === 'Dados salvos.' ? 'success' : 'warning'}>{msg}</Notice>}
          <Button type="submit" disabled={save.isPending || pwd.isPending}>Salvar alterações</Button>
        </div>
      </form>
    </Panel>
  );
}
