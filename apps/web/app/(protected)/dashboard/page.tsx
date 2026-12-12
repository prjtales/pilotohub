'use client';

import Link from 'next/link';
import { useState } from 'react';
import { BarChart, Card, Kpi, Notice, PageHeader, Panel, Progress, Spinner, Tabs } from '@/components/ui';
import { useGet } from '@/hooks/use-api';
import { brl, num, WEEKDAYS } from '@/lib/format';

interface S {
  gross: number; expenses: number; net: number; km: number; hours: number; trips: number; avgTicket: number;
  grossPerKm: number; netPerKm: number; grossPerHour: number; netPerHour: number; avgDailyGrossPerKm: number; avgDailyNetPerKm: number;
  expensesByCategory: { category: string; amount: number }[]; weekdayNet: { weekday: number; avgNet: number }[];
  byApp: { app: string; gross: number; trips: number; perKm: number }[];
}
interface D { day: S; week: S; month: S; monthGoal: number | null; costPerKm: number }

export default function DashboardPage() {
  const [tab, setTab] = useState<'day' | 'week' | 'month'>('day');
  const { data, error, isLoading } = useGet<D>('/dashboard');
  const label = { day: 'Hoje', week: 'Semana', month: 'Mês' }[tab];
  if (isLoading) return <Spinner />;
  if (error || !data) return <Notice tone="danger">Não foi possível carregar o painel.</Notice>;
  const s = data[tab];
  const goalPct = data.monthGoal ? Math.max(0, Math.min(100, Math.round((data.month.net / data.monthGoal) * 100))) : null;

  return (
    <>
      <PageHeader kicker="Visão geral" title="Seu resultado">
        <Link href="/corridas" className="inline-flex min-h-11 items-center rounded-full bg-[var(--text-primary)] px-5 text-sm font-medium text-[var(--bg-mist)] transition-colors duration-200 hover:bg-[var(--accent-hover)]">+ Corrida</Link>
        <Link href="/extrato" className="inline-flex min-h-11 items-center rounded-full border border-[var(--accent-soft)] bg-[var(--bg-glass)] px-5 text-sm font-medium text-[var(--text-secondary)] transition-colors duration-200 hover:bg-[var(--bg-mist)]">+ Lançamento</Link>
      </PageHeader>

      {data.costPerKm === 0 && (
        <div className="mb-5"><Notice tone="warning">Seu custo por km ainda não está configurado. <Link href="/veiculo" className="font-medium text-[var(--accent)] underline">Configurar o veículo</Link> para o Copiloto e os relatórios ficarem precisos.</Notice></div>
      )}

      <Tabs value={tab} onChange={setTab} items={[{ id: 'day', label: 'Hoje' }, { id: 'week', label: 'Semana' }, { id: 'month', label: 'Mês' }]} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={`Líquido · ${label}`} value={brl(s.net)} tone={s.net < 0 ? 'danger' : undefined} sub={`Bruto ${brl(s.gross)} · gastos ${brl(s.expenses)}`} />
        <Kpi label="Líquido por km" value={brl(s.netPerKm)} sub={`Bruto ${brl(s.grossPerKm)}/km`} />
        <Kpi label="Líquido por hora" value={brl(s.netPerHour)} sub={`Bruto ${brl(s.grossPerHour)}/h`} />
        <Kpi label="Corridas" value={String(s.trips)} sub={`${num(s.km, 1)} km · ${num(s.hours, 1)} h · ticket ${brl(s.avgTicket)}`} />
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Panel>
          <h2 className="mb-1 text-base">Médias do dia (no período)</h2>
          <p className="mb-3 text-xs text-[var(--text-muted)]">Média por km de cada dia trabalhado.</p>
          <div className="grid grid-cols-2 gap-3">
            <div><div className="text-xs text-[var(--text-muted)]">Bruto por km</div><div className="num text-xl text-[var(--text-primary)]">{brl(s.avgDailyGrossPerKm)}</div></div>
            <div><div className="text-xs text-[var(--text-muted)]">Líquido por km</div><div className="num text-xl text-[var(--text-primary)]">{brl(s.avgDailyNetPerKm)}</div></div>
          </div>
        </Panel>
        <Panel>
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-base">Meta do mês</h2>
            {goalPct !== null && <span className="num text-[var(--accent)]">{goalPct}%</span>}
          </div>
          {data.monthGoal ? (
            <>
              <Progress pct={goalPct ?? 0} />
              <p className="mt-2 text-xs text-[var(--text-muted)]">{brl(Math.max(0, data.month.net))} de {brl(data.monthGoal)} · faltam {brl(Math.max(0, data.monthGoal - data.month.net))}</p>
            </>
          ) : (
            <p className="text-sm">Defina uma meta para acompanhar o quanto falta. <Link href="/metas" className="text-[var(--accent)] underline">Criar meta</Link></p>
          )}
        </Panel>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Panel>
          <h2 className="mb-3 text-base">Líquido médio por dia da semana · mês</h2>
          <BarChart data={data.month.weekdayNet.map((w) => ({ label: WEEKDAYS[w.weekday], value: w.avgNet }))} format={(n) => num(n, 0)} />
        </Panel>
        <Panel>
          <h2 className="mb-3 text-base">Para onde vai o dinheiro · {label.toLowerCase()}</h2>
          {s.expensesByCategory.length === 0 && <p className="text-sm text-[var(--text-muted)]">Sem gastos no período.</p>}
          <ul className="space-y-2">
            {s.expensesByCategory.map((e) => (
              <li key={e.category} className="flex justify-between text-sm"><span>{e.category}</span><span className="num text-[var(--text-primary)]">{brl(e.amount)}</span></li>
            ))}
          </ul>
        </Panel>
      </div>

      {s.byApp.length > 0 && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {s.byApp.map((a) => (
            <Card key={a.app}><div className="text-xs text-[var(--text-muted)]">{a.app}</div><div className="num text-xl text-[var(--text-primary)]">{brl(a.gross)}</div><div className="text-xs text-[var(--text-muted)]">{a.trips} corridas · {brl(a.perKm)}/km</div></Card>
          ))}
        </div>
      )}
    </>
  );
}
