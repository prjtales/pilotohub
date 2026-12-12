'use client';

import { useState } from 'react';
import { Button, DataTable, Field, Input, Notice, PageHeader, Panel, Select, Spinner } from '@/components/ui';
import { errorText, useGet, useSend } from '@/hooks/use-api';
import { dateTimeBR, num } from '@/lib/format';

interface Shift { id: string; startedAt: string; endedAt: string | null; km: number; app: string | null }
const INV = ['/shifts', '/dashboard', '/metrics', '/reports'];

export default function JornadasPage() {
  const shifts = useGet<{ items: Shift[]; open: Shift | null }>('/shifts');
  const [app, setApp] = useState('UBER');
  const [km, setKm] = useState('');
  const start = useSend('POST', '/shifts/start', INV);
  const end = useSend<{ id: string; km: number }>('POST', (b) => `/shifts/${b.id}/end`, INV);
  const del = useSend<string>('DELETE', (id) => `/shifts/${id}`, INV);
  const open = shifts.data?.open;
  const hours = (s: Shift) => (s.endedAt ? (new Date(s.endedAt).getTime() - new Date(s.startedAt).getTime()) / 3600000 : 0);

  return (
    <>
      <PageHeader kicker="Jornadas" title="Horas e km rodados" />
      <Panel className="mb-4">
        {open ? (
          <div className="space-y-3">
            <Notice tone="info">Jornada em andamento desde {dateTimeBR(open.startedAt)}. Ao encerrar, informe os km rodados.</Notice>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Km rodados na jornada"><Input inputMode="decimal" value={km} onChange={(e) => setKm(e.target.value)} placeholder="Ex.: 142,5" /></Field>
              <Button disabled={end.isPending || !km} onClick={() => end.mutate({ id: open.id, km: Number(km.replace(',', '.')) }, { onSuccess: () => setKm('') })}>Encerrar jornada</Button>
            </div>
            {end.error && <Notice tone="danger">{errorText(end.error)}</Notice>}
          </div>
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            <Field label="App principal"><Select value={app} onChange={(e) => setApp(e.target.value)}><option>UBER</option><option>99</option><option>INDRIVE</option><option>IFOOD</option></Select></Field>
            <Button disabled={start.isPending} onClick={() => start.mutate({ app } as never)}>Iniciar jornada</Button>
            {start.error && <Notice tone="danger">{errorText(start.error)}</Notice>}
          </div>
        )}
      </Panel>
      <Panel>
        {shifts.isLoading ? <Spinner /> : (
          <DataTable
            rows={shifts.data?.items ?? []}
            empty="Nenhuma jornada neste mês."
            columns={[
              { header: 'Início', cell: (r) => dateTimeBR(r.startedAt) },
              { header: 'Fim', cell: (r) => (r.endedAt ? dateTimeBR(r.endedAt) : 'em andamento') },
              { header: 'Horas', className: 'num', cell: (r) => num(hours(r), 1) },
              { header: 'Km', className: 'num', cell: (r) => num(r.km, 1) },
              { header: 'App', cell: (r) => r.app ?? '—' },
              { header: '', cell: (r) => <button onClick={() => confirm('Apagar esta jornada?') && del.mutate(r.id)} className="min-h-9 text-xs text-[var(--danger)] hover:underline">Apagar</button> },
            ]}
          />
        )}
      </Panel>
    </>
  );
}
