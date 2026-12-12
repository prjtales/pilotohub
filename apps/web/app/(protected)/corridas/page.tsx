'use client';

import { useState } from 'react';
import { Badge, Button, DataTable, Field, Input, Modal, Notice, PageHeader, Panel, Select, Spinner, Textarea } from '@/components/ui';
import { errorText, useGet, useSend } from '@/hooks/use-api';
import { brl, dateTimeBR, localInputToISO, nowLocalInput, num } from '@/lib/format';

interface Trip { id: string; app: string; amount: number; km: number; minutes: number; startedAt: string; source: string; perKm: number; perHour: number }
interface Res { items: Trip[]; best: Trip[]; worst: Trip[] }
const INV = ['/customers', '/trips', '/dashboard', '/metrics', '/reports', '/goals'];

export default function CorridasPage() {
  const trips = useGet<Res>('/trips');
  const [add, setAdd] = useState(false);
  const [imp, setImp] = useState(false);
  const del = useSend<string>('DELETE', (id) => `/trips/${id}`, INV);

  return (
    <>
      <PageHeader kicker="Corridas" title="Preço do km por corrida · mês atual">
        <Button variant="ghost" onClick={() => setImp(true)}>Importar extrato (CSV)</Button>
        <Button onClick={() => setAdd(true)}>+ Corrida</Button>
      </PageHeader>

      {trips.data && trips.data.items.length > 0 && (
        <div className="mb-4 grid gap-3 md:grid-cols-2">
          <Panel><h2 className="mb-2 text-base">Melhores R$/km</h2>{trips.data.best.map((t) => <Row key={t.id} t={t} />)}</Panel>
          <Panel><h2 className="mb-2 text-base">Piores R$/km</h2>{trips.data.worst.map((t) => <Row key={t.id} t={t} />)}</Panel>
        </div>
      )}

      <Panel>
        {trips.isLoading ? <Spinner /> : (
          <DataTable
            rows={trips.data?.items ?? []}
            empty="Nenhuma corrida neste mês. Lance uma corrida ou importe o extrato da Uber."
            columns={[
              { header: 'Data', cell: (r) => dateTimeBR(r.startedAt) },
              { header: 'App', cell: (r) => <Badge tone="accent">{r.app}</Badge> },
              { header: 'Valor', className: 'num', cell: (r) => brl(r.amount) },
              { header: 'Km', className: 'num', cell: (r) => num(r.km, 1) },
              { header: 'Min', className: 'num', cell: (r) => r.minutes },
              { header: 'R$/km', className: 'num', cell: (r) => brl(r.perKm) },
              { header: 'R$/h', className: 'num', cell: (r) => brl(r.perHour) },
              { header: '', cell: (r) => <button onClick={() => confirm('Apagar esta corrida?') && del.mutate(r.id)} className="min-h-9 text-xs text-[var(--danger)] hover:underline">Apagar</button> },
            ]}
          />
        )}
      </Panel>
      <TripModal open={add} onClose={() => setAdd(false)} />
      <ImportModal open={imp} onClose={() => setImp(false)} />
    </>
  );
}

function Row({ t }: { t: Trip }) {
  return <div className="flex justify-between border-b border-[var(--border)] py-1.5 text-sm last:border-0"><span>{t.app} · {dateTimeBR(t.startedAt)}</span><span className="num text-[var(--text-primary)]">{brl(t.perKm)}/km</span></div>;
}

function TripModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [f, setF] = useState({ app: 'UBER', amount: '', km: '', minutes: '', startedAt: nowLocalInput(), customerId: '' });
  const save = useSend('POST', '/trips', INV);
  const customers = useGet<{ items: { id: string; name: string }[] }>(open && f.app === 'PARTICULAR' ? '/customers' : null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const n = (v: string) => Number(v.replace(',', '.'));
  return (
    <Modal open={open} onClose={onClose} title="Nova corrida">
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ app: f.app, amount: n(f.amount), km: n(f.km), minutes: Math.round(n(f.minutes)), startedAt: localInputToISO(f.startedAt), ...(f.app === 'PARTICULAR' && f.customerId ? { customerId: f.customerId } : {}) } as never, { onSuccess: () => { setF({ ...f, amount: '', km: '', minutes: '' }); onClose(); } });
      }}>
        <Field label="App"><Select value={f.app} onChange={set('app')}><option>UBER</option><option>99</option><option>INDRIVE</option><option>IFOOD</option><option>PARTICULAR</option><option>OUTRO</option></Select></Field>
        {f.app === 'PARTICULAR' && (
          <Field label="Cliente (para faturar)" hint="Opcional. Cadastre clientes em Administração › Clientes.">
            <Select value={f.customerId} onChange={set('customerId')}><option value="">Sem cliente</option>{customers.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          </Field>
        )}
        <div className="grid grid-cols-3 gap-3">
          <Field label="Valor (R$)"><Input required inputMode="decimal" value={f.amount} onChange={set('amount')} /></Field>
          <Field label="Km"><Input required inputMode="decimal" value={f.km} onChange={set('km')} /></Field>
          <Field label="Minutos"><Input required inputMode="numeric" value={f.minutes} onChange={set('minutes')} /></Field>
        </div>
        <Field label="Início"><Input type="datetime-local" required value={f.startedAt} onChange={set('startedAt')} /></Field>
        {save.error && <Notice tone="danger">{errorText(save.error)}</Notice>}
        <Button type="submit" disabled={save.isPending} className="w-full">{save.isPending ? 'Salvando…' : 'Salvar corrida'}</Button>
      </form>
    </Modal>
  );
}

function ImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [source, setSource] = useState('UBER');
  const [csv, setCsv] = useState('');
  const [result, setResult] = useState<{ total: number; imported: number; skipped: number; invalid: number; errors: { line: number; reason: string }[] } | null>(null);
  const send = useSend<{ source: string; csv: string }, NonNullable<typeof result>>('POST', '/imports/trips-csv', INV);
  return (
    <Modal open={open} onClose={onClose} title="Importar extrato (CSV)">
      <div className="space-y-4">
        <p className="text-sm">Aceita CSV com colunas de <b>data</b>, <b>valor</b>, <b>distância (km)</b> e <b>duração</b> (opcional: <b>id</b> da viagem, para não duplicar). Datas no formato dd/mm/aaaa hh:mm.</p>
        <details className="rounded-[12px] border border-[var(--border)] px-4 py-2 text-sm" open>
          <summary className="min-h-9 cursor-pointer font-medium text-[var(--text-primary)]">Como exportar o extrato da Uber</summary>
          <ol className="list-decimal space-y-1 pb-2 pl-5 pt-2">
            <li>Entre em <b>drivers.uber.com</b> (ou no app Uber Driver) e abra <b>Rendimentos</b> › <b>Relatórios</b>.</li>
            <li>Escolha o período (por exemplo, o mês) e baixe o relatório de viagens em <b>CSV</b>.</li>
            <li>Se não encontrar, peça seus dados em <b>Conta › Privacidade › Baixar seus dados</b>; a Uber envia um arquivo com o histórico de viagens.</li>
            <li>Volte aqui, clique em <b>Arquivo</b> e anexe o .csv (ou cole o conteúdo). Corridas já importadas não duplicam.</li>
          </ol>
          <p className="pb-1 text-xs text-[var(--text-muted)]">A Uber muda os menus com frequência. Se o arquivo vier com outros nomes de coluna, renomeie o cabeçalho para <i>data</i>, <i>valor</i>, <i>distância</i> e <i>duração</i>.</p>
        </details>
        <Field label="App de origem"><Select value={source} onChange={(e) => setSource(e.target.value)}><option>UBER</option><option>99</option><option>INDRIVE</option><option>IFOOD</option></Select></Field>
        <Field label="Arquivo"><Input type="file" accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); }} /></Field>
        <Field label="…ou cole o conteúdo"><Textarea value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={'ID;Data;Valor;Distância (km);Duração\nA1;10/12/2026 08:30;R$ 28,10;9,2;24 min'} /></Field>
        {send.error && <Notice tone="danger">{errorText(send.error)}</Notice>}
        {result && <Notice tone="success">{result.imported} importadas, {result.skipped} já existiam, {result.invalid} inválidas.{result.errors.slice(0, 3).map((e) => <div key={e.line} className="text-xs">Linha {e.line}: {e.reason}</div>)}</Notice>}
        <Button disabled={send.isPending || csv.length < 10} onClick={() => send.mutate({ source, csv }, { onSuccess: setResult })} className="w-full">{send.isPending ? 'Importando…' : 'Importar'}</Button>
      </div>
    </Modal>
  );
}
