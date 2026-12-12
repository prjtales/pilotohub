'use client';

import { useEffect, useState } from 'react';
import { Button, Field, Input, Notice, PageHeader, Panel, Spinner } from '@/components/ui';
import { errorText, useGet, useSend } from '@/hooks/use-api';
import { PixQr } from '@/components/pix-qr';

interface Settings { pixKey: string; pixHolderName: string; pixCity: string; configured: boolean }

export default function RecebimentoPage() {
  const s = useGet<Settings>('/pix-settings');
  const [f, setF] = useState({ pixKey: '', pixHolderName: '', pixCity: '' });
  const save = useSend('PUT', '/pix-settings', ['/pix-settings']);
  useEffect(() => { if (s.data) setF({ pixKey: s.data.pixKey, pixHolderName: s.data.pixHolderName, pixCity: s.data.pixCity }); }, [s.data]);
  if (s.isLoading) return <Spinner />;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <>
      <PageHeader kicker="Administração" title="Chave Pix para receber" />
      <Panel className="max-w-xl">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(f as never); }}>
          <Field label="Chave Pix" hint="CPF/CNPJ, e-mail, telefone (+5511999990000) ou chave aleatória.">
            <Input required value={f.pixKey} onChange={set('pixKey')} />
          </Field>
          <Field label="Nome do recebedor" hint="Aparece para o cliente ao pagar (até 25 caracteres).">
            <Input required maxLength={60} value={f.pixHolderName} onChange={set('pixHolderName')} />
          </Field>
          <Field label="Cidade"><Input required maxLength={40} value={f.pixCity} onChange={set('pixCity')} /></Field>
          {save.error && <Notice tone="danger">{errorText(save.error)}</Notice>}
          {save.isSuccess && <Notice tone="success">Salvo. As próximas faturas usam esta chave.</Notice>}
          <Button type="submit" disabled={save.isPending}>Salvar</Button>
        </form>
        <p className="mt-4 text-xs text-[var(--text-muted)]">O QR Code é gerado aqui, a partir da sua chave: o dinheiro vai direto para a sua conta e o PilotoHub não recebe nem confirma o pagamento. Depois de conferir o Pix no seu banco, marque a fatura como paga.</p>
      </Panel>
      {save.isSuccess && f.pixKey && (
        <Panel className="mt-4 max-w-xl">
          <h2 className="mb-3 text-base">Teste (R$ 1,00)</h2>
          <TestQr f={f} />
        </Panel>
      )}
    </>
  );
}

function TestQr({ f }: { f: { pixKey: string; pixHolderName: string; pixCity: string } }) {
  // payload de exemplo calculado no servidor seria ideal; aqui reaproveitamos o pacote compartilhado
  const [payload, setPayload] = useState('');
  useEffect(() => {
    import('@pilotohub/shared').then((m) => setPayload(m.buildPixPayload({ key: f.pixKey, name: f.pixHolderName, city: f.pixCity, amount: 1, txid: 'TESTE' })));
  }, [f.pixKey, f.pixHolderName, f.pixCity]);
  return payload ? <PixQr payload={payload} size={200} /> : <Spinner />;
}
