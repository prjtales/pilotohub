'use client';

import { useState } from 'react';
import { Badge, BarChart, Button, Kpi, Notice, PageHeader, Panel, Spinner, Tabs } from '@/components/ui';
import { apiCall } from '@/app/actions';
import { useGet } from '@/hooks/use-api';
import { brl, num, WEEKDAYS } from '@/lib/format';

interface S {
  period: { from: string; to: string }; gross: number; expenses: number; net: number; km: number; hours: number; trips: number;
  grossPerKm: number; netPerKm: number; grossPerHour: number; netPerHour: number; margin: number;
  expensesByCategory: { category: string; amount: number }[]; weekdayNet: { weekday: number; avgNet: number }[];
  byApp: { app: string; gross: number; trips: number; km: number; perKm: number }[];
}
interface R { current: S; previous: S; delta: { net: number | null; gross: number | null; netPerHour: number | null; netPerKm: number | null }; insights: { kind: string; title: string; text: string }[] }

const Delta = ({ v }: { v: number | null }) => (v === null ? null : <Badge tone={v >= 0 ? 'success' : 'danger'}>{v >= 0 ? '▲' : '▼'} {Math.abs(v)}%</Badge>);

export default function RelatoriosPage() {
  const [tab, setTab] = useState<'week' | 'month'>('month');
  const { data, isLoading, error } = useGet<R>(`/reports/overview?period=${tab}`);
  const [pdfBusy, setPdfBusy] = useState(false);

  async function downloadPdf() {
    setPdfBusy(true);
    const r = await apiCall('GET', `/reports/pdf?period=${tab}`);
    setPdfBusy(false);
    const b64 = (r.data as { pdfBase64?: string }).pdfBase64;
    if (r.status !== 200 || !b64) return alert('Não foi possível gerar o PDF.');
    const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'application/pdf' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pilotohub-relatorio-${tab}.pdf`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <>
      <PageHeader kicker="Relatórios" title="Saiba onde está o seu lucro">
        <Button variant="ghost" onClick={downloadPdf} disabled={pdfBusy}>{pdfBusy ? 'Gerando…' : 'Baixar PDF'}</Button>
      </PageHeader>
      <Tabs value={tab} onChange={setTab} items={[{ id: 'week', label: 'Semana' }, { id: 'month', label: 'Mês' }]} />
      {isLoading && <Spinner />}
      {error && <Notice tone="danger">Não foi possível carregar o relatório.</Notice>}
      {data && (
        <>
          <p className="mb-3 text-xs text-[var(--text-muted)]">{data.current.period.from} a {data.current.period.to} · comparado com o período anterior</p>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Líquido" value={brl(data.current.net)} sub={<Delta v={data.delta.net} />} tone={data.current.net < 0 ? 'danger' : undefined} />
            <Kpi label="Ganhos brutos" value={brl(data.current.gross)} sub={<Delta v={data.delta.gross} />} />
            <Kpi label="Líquido / hora" value={brl(data.current.netPerHour)} sub={<Delta v={data.delta.netPerHour} />} />
            <Kpi label="Líquido / km" value={brl(data.current.netPerKm)} sub={<Delta v={data.delta.netPerKm} />} />
          </div>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <Panel><h2 className="mb-3 text-base">Líquido médio por dia da semana</h2><BarChart data={data.current.weekdayNet.map((w) => ({ label: WEEKDAYS[w.weekday], value: w.avgNet }))} format={(n) => num(n, 0)} /></Panel>
            <Panel>
              <h2 className="mb-3 text-base">Para onde vai o dinheiro</h2>
              {data.current.expensesByCategory.length === 0 && <p className="text-sm text-[var(--text-muted)]">Sem gastos no período.</p>}
              {data.current.expensesByCategory.map((e) => (
                <div key={e.category} className="mb-2">
                  <div className="flex justify-between text-sm"><span>{e.category}</span><span className="num text-[var(--text-primary)]">{brl(e.amount)}</span></div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--bg-mist)]"><div className="h-full bg-[var(--accent)]" style={{ width: `${data.current.expenses ? (e.amount / data.current.expenses) * 100 : 0}%` }} /></div>
                </div>
              ))}
            </Panel>
          </div>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <Panel>
              <h2 className="mb-3 text-base">Por app</h2>
              {data.current.byApp.length === 0 && <p className="text-sm text-[var(--text-muted)]">Sem corridas no período.</p>}
              {data.current.byApp.map((a) => <div key={a.app} className="flex justify-between border-b border-[var(--border)] py-1.5 text-sm last:border-0"><span>{a.app} · {a.trips} corridas</span><span className="num text-[var(--text-primary)]">{brl(a.gross)} · {brl(a.perKm)}/km</span></div>)}
            </Panel>
            <Panel>
              <h2 className="mb-3 text-base">Destaques</h2>
              {data.insights.length === 0 && <p className="text-sm text-[var(--text-muted)]">Lance mais corridas e gastos para ver destaques.</p>}
              <ul className="space-y-3">{data.insights.map((i) => <li key={i.kind}><div className="text-sm font-medium text-[var(--text-primary)]">{i.title}</div><div className="text-xs text-[var(--text-muted)]">{i.text}</div></li>)}</ul>
            </Panel>
          </div>
        </>
      )}
    </>
  );
}
