'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, DataTable, Field, Input, Modal, Notice, PageHeader, Panel, Spinner, Textarea } from '@/components/ui';
import { errorText, useGet, useSend } from '@/hooks/use-api';
import { brl } from '@/lib/format';

interface Customer { id: string; name: string; phone: string | null; email: string | null; document: string | null; notes: string | null; active: boolean; pending: { count: number; amount: number } }
const EMPTY = { name: '', phone: '', email: '', document: '', notes: '' };

export default function ClientesPage() {
  const [q, setQ] = useState('');
  const list = useGet<{ items: Customer[] }>(`/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  const [edit, setEdit] = useState<Customer | 'new' | null>(null);
  const del = useSend<string>('DELETE', (id) => `/customers/${id}`, ['/customers']);

  return (
    <>
      <PageHeader kicker="Administração" title="Clientes">
        <div style={{ width: 220 }}><Input placeholder="Buscar cliente" aria-label="Buscar cliente" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Button onClick={() => setEdit('new')}>+ Cliente</Button>
      </PageHeader>
      <p className="mb-4 text-sm">Cadastre quem contrata suas corridas particulares. Depois é só escolher o cliente ao lançar a corrida e emitir a fatura com QR Code Pix.</p>
      <Panel>
        {list.isLoading ? <Spinner /> : (
          <DataTable rows={list.data?.items ?? []} empty="Nenhum cliente ainda. Clique em “+ Cliente”." columns={[
            { header: 'Nome', cell: (c) => <span className="text-[var(--text-primary)]">{c.name}</span> },
            { header: 'WhatsApp', cell: (c) => c.phone ?? '—' },
            { header: 'A faturar', cell: (c) => c.pending.count ? <Badge tone="warning">{brl(c.pending.amount)} · {c.pending.count} corrida(s)</Badge> : '—' },
            {
              header: '', cell: (c) => (
                <div className="flex gap-2">
                  {c.pending.count > 0 && <Link href={`/faturas?cliente=${c.id}`} className="text-[var(--accent)] underline">Faturar</Link>}
                  <button className="text-[var(--accent)] underline" onClick={() => setEdit(c)}>Editar</button>
                  <button className="text-[var(--danger)] underline" onClick={() => confirm(`Remover ${c.name}? Com histórico, o cliente é apenas arquivado.`) && del.mutate(c.id)}>Remover</button>
                </div>
              ),
            },
          ]} />
        )}
      </Panel>
      {edit && <CustomerModal key={typeof edit === 'string' ? 'new' : edit.id} customer={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function CustomerModal({ customer, onClose }: { customer: Customer | null; onClose: () => void }) {
  const [f, setF] = useState(customer ? { name: customer.name, phone: customer.phone ?? '', email: customer.email ?? '', document: customer.document ?? '', notes: customer.notes ?? '' } : EMPTY);
  const create = useSend('POST', '/customers', ['/customers']);
  const update = useSend('PUT', `/customers/${customer?.id}`, ['/customers']);
  const mut = customer ? update : create;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title={customer ? 'Editar cliente' : 'Novo cliente'}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); mut.mutate(f as never, { onSuccess: onClose }); }}>
        <Field label="Nome"><Input required minLength={2} value={f.name} onChange={set('name')} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="WhatsApp" hint="Com DDD. Usado para enviar a fatura."><Input inputMode="tel" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="CPF/CNPJ (opcional)"><Input inputMode="numeric" value={f.document} onChange={set('document')} /></Field>
        </div>
        <Field label="E-mail (opcional)"><Input type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Observações"><Textarea rows={3} maxLength={500} value={f.notes} onChange={set('notes')} /></Field>
        {mut.error && <Notice tone="danger">{errorText(mut.error)}</Notice>}
        <Button type="submit" disabled={mut.isPending} className="w-full">{mut.isPending ? 'Salvando…' : 'Salvar'}</Button>
      </form>
    </Modal>
  );
}
