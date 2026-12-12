'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Badge, Button, DataTable, Field, Input, Kpi, Modal, Notice, PageHeader, Panel, Select, Spinner, Textarea } from '@/components/ui';
import { errorText, useGet, useSend } from '@/hooks/use-api';
import { PixQr } from '@/components/pix-qr';
import { brl, dateBR, dateTimeBR } from '@/lib/format';

interface Invoice { id: string; number: number; status: 'OPEN' | 'PAID' | 'CANCELED'; total: number; dueDate: string | null; createdAt: string; customer: { name: string }; _count: { trips: number } }
interface Detail extends Invoice { publicToken: string; notes: string | null; pixPayload: string | null; paidAt: string | null; customer: { name: string; phone: string | null }; trips: { id: string; startedAt: string; km: number; minutes: number; amount: number }[] }

const TONE = { OPEN: 'warning', PAID: 'success', CANCELED: 'muted' } as const;
const LABEL = { OPEN: 'Em aberto', PAID: 'Paga', CANCELED: 'Cancelada' } as const;
const INV = ['/invoices', '/customers', '/trips'];

export default function FaturasPage() {
  return <Suspense><Inner /></Suspense>;
}

function Inner() {
  const pre = useSearchParams().get('cliente');
  const list = useGet<{ items: Invoice[]; totals: { open: number; paid: number } }>('/invoices');
  const pix = useGet<{ configured: boolean }>('/pix-settings');
  const [creating, setCreating] = useState(!!pre);
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <>
      <PageHeader kicker="Corridas particulares" title="Faturas com Pix">
        <Button onClick={() => setCreating(true)} disabled={pix.data ? !pix.data.configured : false}>+ Nova fatura</Button>
      </PageHeader>
      {pix.data && !pix.data.configured && (
        <div className="mb-4"><Notice tone="warning">Cadastre sua chave Pix para emitir faturas: <Link href="/recebimento" className="underline">Administração › Chave Pix</Link>.</Notice></div>
      )}
      <div className="mb-4 grid grid-cols-2 gap-3">
        <Kpi label="A receber" value={brl(list.data?.totals.open ?? 0)} tone={undefined} />
        <Kpi label="Recebido" value={brl(list.data?.totals.paid ?? 0)} tone="success" />
      </div>
      <Panel>
        {list.isLoading ? <Spinner /> : (
          <DataTable rows={list.data?.items ?? []} empty="Nenhuma fatura ainda. Lance corridas particulares para um cliente e clique em “+ Nova fatura”." columns={[
            { header: 'Nº', cell: (i) => `#${i.number}` },
            { header: 'Cliente', cell: (i) => <span className="text-[var(--text-primary)]">{i.customer.name}</span> },
            { header: 'Emissão', cell: (i) => dateBR(i.createdAt) },
            { header: 'Vencimento', cell: (i) => (i.dueDate ? dateBR(i.dueDate) : '—') },
            { header: 'Total', cell: (i) => <span className="num">{brl(i.total)}</span> },
            { header: 'Status', cell: (i) => <Badge tone={TONE[i.status]}>{LABEL[i.status]}</Badge> },
            { header: '', cell: (i) => <button className="text-[var(--accent)] underline" onClick={() => setOpenId(i.id)}>Abrir</button> },
          ]} />
        )}
      </Panel>
      {creating && <NewInvoice presetCustomer={pre ?? ''} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); setOpenId(id); }} />}
      {openId && <InvoiceModal id={openId} onClose={() => setOpenId(null)} />}
    </>
  );
}

function NewInvoice({ presetCustomer, onClose, onCreated }: { presetCustomer: string; onClose: () => void; onCreated: (id: string) => void }) {
  const customers = useGet<{ items: { id: string; name: string; pending: { count: number } }[] }>('/customers');
  const [customerId, setCustomerId] = useState(presetCustomer);
  const trips = useGet<{ items: { id: string; startedAt: string; km: number; amount: number }[] }>(customerId ? `/customers/${customerId}/unbilled-trips` : null);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const create = useSend<unknown, { id: string }>('POST', '/invoices', INV);
  const items = trips.data?.items ?? [];
  // por padrão, todas as corridas pendentes ficam marcadas
  const isOn = (id: string) => picked[id] ?? true;
  const chosen = items.filter((t) => isOn(t.id));
  const total = chosen.reduce((a, t) => a + t.amount, 0);

  return (
    <Modal open onClose={onClose} title="Nova fatura">
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault();
        create.mutate({ customerId, tripIds: chosen.map((t) => t.id), dueDate: dueDate || null, notes: notes || null }, { onSuccess: (r) => onCreated(r.id) });
      }}>
        <Field label="Cliente">
          <Select required value={customerId} onChange={(e) => { setCustomerId(e.target.value); setPicked({}); }}>
            <option value="">Selecione…</option>
            {customers.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}{c.pending.count ? ` — ${c.pending.count} a faturar` : ''}</option>)}
          </Select>
        </Field>
        {customerId && (trips.isLoading ? <Spinner /> : items.length === 0 ? <Notice tone="warning">Este cliente não tem corridas a faturar.</Notice> : (
          <div className="max-h-56 space-y-1 overflow-y-auto rounded-[12px] border border-[var(--border)] p-2">
            {items.map((t) => (
              <label key={t.id} className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" checked={isOn(t.id)} onChange={(e) => setPicked({ ...picked, [t.id]: e.target.checked })} />
                <span className="flex-1">{dateTimeBR(t.startedAt)} · {t.km.toLocaleString('pt-BR')} km</span>
                <span className="num text-[var(--text-primary)]">{brl(t.amount)}</span>
              </label>
            ))}
          </div>
        ))}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Vencimento (opcional)"><Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
          <div className="flex items-end pb-1 text-sm">Total: <b className="num ml-2 text-[var(--text-primary)]">{brl(total)}</b></div>
        </div>
        <Field label="Observações (aparecem na fatura)"><Textarea rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        {create.error && <Notice tone="danger">{errorText(create.error)}</Notice>}
        <Button type="submit" disabled={create.isPending || chosen.length === 0} className="w-full">{create.isPending ? 'Emitindo…' : 'Emitir fatura'}</Button>
      </form>
    </Modal>
  );
}

function InvoiceModal({ id, onClose }: { id: string; onClose: () => void }) {
  const d = useGet<Detail>(`/invoices/${id}`);
  const pay = useSend('POST', `/invoices/${id}/pay`, INV);
  const cancel = useSend('POST', `/invoices/${id}/cancel`, INV);
  const [copied, setCopied] = useState(false);
  const inv = d.data;
  const link = inv && typeof window !== 'undefined' ? `${window.location.origin}/fatura/${inv.publicToken}` : '';
  const phone = inv?.customer.phone?.replace(/\D/g, '') ?? '';
  const msg = inv ? `Olá, ${inv.customer.name}! Segue a fatura #${inv.number} no valor de ${brl(inv.total)}. Pague pelo Pix: ${link}` : '';
  const wa = `https://wa.me/${phone ? (phone.length <= 11 ? '55' + phone : phone) : ''}?text=${encodeURIComponent(msg)}`;

  return (
    <Modal open onClose={onClose} title={inv ? `Fatura #${inv.number}` : 'Fatura'}>
      {!inv ? <Spinner /> : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><div className="text-sm">{inv.customer.name}</div><div className="num text-2xl text-[var(--text-primary)]">{brl(inv.total)}</div></div>
            <Badge tone={TONE[inv.status]}>{LABEL[inv.status]}{inv.paidAt ? ` · ${dateBR(inv.paidAt)}` : ''}</Badge>
          </div>
          <div className="max-h-32 overflow-y-auto text-sm">
            {inv.trips.map((t) => <div key={t.id} className="flex justify-between border-b border-[var(--border)] py-1"><span>{dateTimeBR(t.startedAt)} · {t.km.toLocaleString('pt-BR')} km</span><span className="num">{brl(t.amount)}</span></div>)}
          </div>
          {inv.pixPayload && <PixQr payload={inv.pixPayload} size={220} />}
          {inv.status === 'OPEN' && (
            <>
              <div className="flex flex-wrap gap-2">
                <a href={wa} target="_blank" rel="noreferrer"><Button type="button">Enviar por WhatsApp</Button></a>
                <Button type="button" variant="ghost" onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? 'Link copiado!' : 'Copiar link da fatura'}</Button>
              </div>
              <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-3">
                <Button type="button" onClick={() => confirm('Confirmou o recebimento do Pix no seu banco?') && pay.mutate(undefined as never)} disabled={pay.isPending}>Marcar como paga</Button>
                <Button type="button" variant="ghost" onClick={() => confirm('Cancelar a fatura? As corridas voltam a ficar disponíveis para faturar.') && cancel.mutate(undefined as never, { onSuccess: onClose })} disabled={cancel.isPending}>Cancelar fatura</Button>
              </div>
            </>
          )}
          {(pay.error || cancel.error) && <Notice tone="danger">{errorText(pay.error ?? cancel.error)}</Notice>}
        </div>
      )}
    </Modal>
  );
}
