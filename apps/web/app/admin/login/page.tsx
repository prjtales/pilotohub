'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { adminTokenAction } from '@/app/actions';
import { Button, Field, GlassCard, Input, Kicker, Notice } from '@/components/ui';

export default function AdminLoginPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const r = await adminTokenAction(token);
    setBusy(false);
    if (r.status === 200 && (r.data as { done?: boolean }).done) return router.replace('/admin');
    if (r.status === 200) return router.push(`/admin/otp?c=${encodeURIComponent((r.data as { challengeId: string }).challengeId)}`);
    const d = r.data as { message?: string; remainingAttempts?: number; secondsUntilUnblock?: number };
    setError(d.secondsUntilUnblock ? `${d.message} Tente em ${d.secondsUntilUnblock}s.` : `${d.message ?? 'Erro'}${d.remainingAttempts !== undefined ? ` Restam ${d.remainingAttempts} tentativa(s).` : ''}`);
  }

  return (
    <main className="halo grid min-h-screen place-items-center px-4">
      <GlassCard className="w-full max-w-md p-7">
        <Kicker>Admin</Kicker>
        <h1 className="mb-1 text-[26px]">Acesso administrativo</h1>
        <p className="mb-5 text-sm">Informe o token de acesso.</p>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Token de acesso"><Input type="password" required autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></Field>
          {error && <Notice tone="danger">{error}</Notice>}
          <Button type="submit" disabled={busy} className="w-full">{busy ? 'Verificando…' : 'Continuar'}</Button>
        </form>
      </GlassCard>
    </main>
  );
}
