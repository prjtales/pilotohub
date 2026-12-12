'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { adminOtpAction } from '@/app/actions';
import { Button, Field, GlassCard, Input, Kicker, Notice } from '@/components/ui';

function OtpForm() {
  const router = useRouter();
  const challengeId = useSearchParams().get('c') ?? '';
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const r = await adminOtpAction(challengeId, code);
    setBusy(false);
    if (r.status === 200) return router.replace('/admin');
    const d = r.data as { message?: string; remainingAttempts?: number };
    setError(`${d.message ?? 'Código inválido.'}${d.remainingAttempts !== undefined ? ` Restam ${d.remainingAttempts} tentativa(s).` : ''}`);
  }

  return (
    <main className="halo grid min-h-screen place-items-center px-4">
      <GlassCard className="w-full max-w-md p-7">
        <Kicker>Admin · etapa 2 de 2</Kicker>
        <h1 className="mb-1 text-[26px]">Código de verificação</h1>
        <p className="mb-5 text-sm">Digite o código de 6 dígitos (válido por 5 minutos, 3 tentativas).</p>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Código"><Input required inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></Field>
          {error && <Notice tone="danger">{error}</Notice>}
          <Button type="submit" disabled={busy || code.length !== 6} className="w-full">{busy ? 'Verificando…' : 'Entrar'}</Button>
        </form>
      </GlassCard>
    </main>
  );
}

export default function AdminOtpPage() {
  return <Suspense><OtpForm /></Suspense>;
}
