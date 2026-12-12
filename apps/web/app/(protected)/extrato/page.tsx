'use client';

import { useState } from 'react';
import { Button, DataTable, Field, Input, Kpi, Modal, Notice, PageHeader, Panel, Select, Spinner, Badge } from '@/components/ui';
import { errorText, useGet, useSend } from '@/hooks/use-api';
import { brl, dateTimeBR, localInputToISO, nowLocalInput } from '@/lib/format';

interface Tx { id: string; kind: 'INCOME' | 'EXPENSE'; amount: number; app: string | null; categoryId: string | null; date: string; description: string | null }
interface Cat { id: string; name: string; kind: string }

export default function ExtratoPage() {
  const [kind, setKind] = useState<'' | 'INCOME' | 'EXPENSE'>('');
  const [open, setOpen] = useState(false);
  const q = kind ? `?kind=${kind}` : '';
  const tx = useGet<{ items: Tx[]; totals: { income: number; expense: number; balance: number } }>(`/transactions${q}`);
  const cats = useGet<{ items: Cat[] }>('/categories');
  const del = useSend<string>('DELETE', (id) => `/transactions/${id}`, ['/transactions', '/dashboard', '/metrics', '/reports']);
  const catName = (id: string | null) => cats.data?.items.find((c) => c.id === id)?.name ?? '—';

  return (
    <>
      <PageHeader kicker="Financeiro" title="Extrato · mês atual">
        <Select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label="Filtrar tipo" style={{ width: 150 }}>
          <option value="">Todos</option><option value="INCOME">Ganhos</option><option value="EXPENSE">Gastos</option>
        </Select>
        <Button onClick={() => setOpen(true)}>+ Lançamento</Button>
      </PageHeader>
      <div className="mb-4 grid grid-cols-3 gap-3">
        <Kpi label="Ganhos" value={brl(tx.data?.totals.income)} tone="success" />
        <Kpi label="Gastos" value={brl(tx.data?.totals.expense)} />
        <Kpi label="Saldo" value={brl(tx.data?.totals.balance)} tone={(tx.data?.totals.balance ?? 0) < 0 ? 'danger' : undefined} />
      </div>
      <p className="mb-3 text-xs text-[var(--text-muted)]">Combustível e manutenção lançados em “Veículo e custos” e as corridas de “Corridas” entram nos resultados automaticamente — não lance duas vezes.</p>
      <Panel>
        {tx.isLoading ? <Spinner /> : (
          <DataTable
            rows={tx.data?.items ?? []}
            empty="Nenhum lançamento neste período."
            columns={[
              { header: 'Data', cell: (r) => dateTimeBR(r.date) },
              { header: 'Tipo', cell: (r) => <Badge tone={r.kind === 'INCOME' ? 'success' : 'danger'}>{r.kind === 'INCOME' ? 'Ganho' : 'Gasto'}</Badge> },
              { header: 'Categoria', cell: (r) => catName(r.categoryId) },
              { header: 'App', cell: (r) => r.app ?? '—' },
              { header: 'Descrição', cell: (r) => r.description ?? '—' },
              { header: 'Valor', className: 'num', cell: (r) => brl(r.amount) },
              { header: '', cell: (r) => <button onClick={() => confirm('Apagar este lançamento?') && del.mutate(r.id)} className="min-h-9 text-xs text-[var(--danger)] hover:underline">Apagar</button> },
            ]}
          />
        )}
      </Panel>
      <TxModal open={open} onClose={() => setOpen(false)} cats={cats.data?.items ?? []} />
    </>
  );
}

function TxModal({ open, onClose, cats }: { open: boolean; onClose: () => void; cats: Cat[] }) {
  const [f, setF] = useState({ kind: 'INCOME', amount: '', app: '', categoryId: '', date: nowLocalInput(), description: '' });
  const save = useSend('POST', '/transactions', ['/transactions', '/dashboard', '/metrics', '/reports', '/goals']);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open={open} onClose={onClose} title="Novo lançamento">
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ kind: f.kind, amount: Number(f.amount.replace(',', '.')), app: f.app || null, categoryId: f.categoryId || null, date: localInputToISO(f.date), description: f.description || null } as never, { onSuccess: () => { setF({ ...f, amount: '', description: '' }); onClose(); } });
      }}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tipo"><Select value={f.kind} onChange={set('kind')}><option value="INCOME">Ganho</option><option value="EXPENSE">Gasto</option></Select></Field>
          <Field label="Valor (R$)"><Input required inputMode="decimal" value={f.amount} onChange={set('amount')} placeholder="0,00" /></Field>
        </div>
        <Field label="Categoria"><Select value={f.categoryId} onChange={set('categoryId')}><option value="">—</option>{cats.filter((c) => c.kind === f.kind).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="App"><Select value={f.app} onChange={set('app')}><option value="">—</option><option>UBER</option><option>99</option><option>INDRIVE</option><option>IFOOD</option></Select></Field>
          <Field label="Data e hora"><Input type="datetime-local" required value={f.date} onChange={set('date')} /></Field>
        </div>
        <Field label="Descrição"><Input value={f.description} onChange={set('description')} maxLength={300} /></Field>
        {save.error && <Notice tone="danger">{errorText(save.error)}</Notice>}
        <Button type="submit" disabled={save.isPending} className="w-full">{save.isPending ? 'Salvando…' : 'Salvar'}</Button>
      </form>
    </Modal>
  );
}
