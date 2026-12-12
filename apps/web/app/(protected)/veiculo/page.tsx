'use client';

import { useState } from 'react';
import { Badge, Button, DataTable, Field, Input, Kpi, Notice, PageHeader, Panel, Select, Spinner, Tabs } from '@/components/ui';
import { errorText, useGet, useSend } from '@/hooks/use-api';
import { brl, dateBR, num, todayYmd } from '@/lib/format';

interface Vehicle { id: string; name: string; brand: string | null; model: string | null; year: number | null; category: string | null; fuelType: string; ownership: string; kmPerLiter: number | null; fuelPrice: number | null; monthlyKm: number | null; odometer: number | null }
interface Suggestion { origin: 'AI' | 'ASSUMPTION'; rationale: string; fuelPerKm: number; maintenancePerKm: number; fixedPerKm: number; depreciationPerKm: number; totalPerKm: number; inputs: Record<string, number> }
interface Profile { id: string; totalPerKm: number; fuelPerKm: number; maintenancePerKm: number; fixedPerKm: number; depreciationPerKm: number; origin: string; createdAt: string }

export default function VeiculoPage() {
  const [tab, setTab] = useState<'veiculo' | 'combustivel' | 'manutencao' | 'fixos'>('veiculo');
  return (
    <>
      <PageHeader kicker="Veículo e custos" title="Custo real por km" />
      <Tabs value={tab} onChange={setTab} items={[{ id: 'veiculo', label: 'Veículo e custo/km' }, { id: 'combustivel', label: 'Combustível' }, { id: 'manutencao', label: 'Manutenção' }, { id: 'fixos', label: 'Custos fixos' }]} />
      {tab === 'veiculo' && <VehicleTab />}
      {tab === 'combustivel' && <FuelTab />}
      {tab === 'manutencao' && <MaintTab />}
      {tab === 'fixos' && <FixedTab />}
    </>
  );
}

const nn = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));

function VehicleTab() {
  const list = useGet<{ items: Vehicle[] }>('/vehicles');
  const v = list.data?.items[0];
  if (list.isLoading) return <Spinner />;
  return (
    <div className="space-y-4">
      <VehicleForm key={v?.id ?? 'new'} v={v} />
      {v && <CostPanel v={v} />}
    </div>
  );
}

function VehicleForm({ v }: { v?: Vehicle }) {
  const [f, setF] = useState({
    name: v?.name ?? '', brand: v?.brand ?? '', model: v?.model ?? '', year: v?.year ? String(v.year) : '', category: v?.category ?? 'HATCH', fuelType: v?.fuelType ?? 'FLEX',
    ownership: v?.ownership ?? 'PROPRIO', kmPerLiter: v?.kmPerLiter ? String(v.kmPerLiter) : '', fuelPrice: v?.fuelPrice ? String(v.fuelPrice) : '', monthlyKm: v?.monthlyKm ? String(v.monthlyKm) : '', odometer: v?.odometer ? String(v.odometer) : '',
  });
  const create = useSend('POST', '/vehicles', ['/vehicles', '/dashboard']);
  const update = useSend('PUT', `/vehicles/${v?.id ?? 'novo'}`, ['/vehicles', '/dashboard']);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const mut = v ? update : create;
  return (
    <Panel>
      <h2 className="mb-3 text-base">{v ? 'Seu veículo' : 'Cadastre seu veículo'}</h2>
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(e) => {
        e.preventDefault();
        mut.mutate({ name: f.name, brand: f.brand || null, model: f.model || null, year: nn(f.year), category: f.category, fuelType: f.fuelType, ownership: f.ownership, kmPerLiter: nn(f.kmPerLiter), fuelPrice: nn(f.fuelPrice), monthlyKm: nn(f.monthlyKm), odometer: nn(f.odometer) } as never);
      }}>
        <Field label="Apelido"><Input required value={f.name} onChange={set('name')} placeholder="Ex.: Onix" /></Field>
        <Field label="Marca"><Input value={f.brand} onChange={set('brand')} /></Field>
        <Field label="Modelo"><Input value={f.model} onChange={set('model')} /></Field>
        <Field label="Ano"><Input inputMode="numeric" value={f.year} onChange={set('year')} /></Field>
        <Field label="Categoria"><Select value={f.category} onChange={set('category')}><option value="MINI">Mini / compacto</option><option value="HATCH">Hatch</option><option value="SEDAN">Sedan</option><option value="SUV">SUV</option><option value="PICKUP">Picape</option></Select></Field>
        <Field label="Combustível"><Select value={f.fuelType} onChange={set('fuelType')}><option>FLEX</option><option>GASOLINA</option><option>ETANOL</option><option>GNV</option><option>DIESEL</option></Select></Field>
        <Field label="Situação"><Select value={f.ownership} onChange={set('ownership')}><option value="PROPRIO">Próprio</option><option value="FINANCIADO">Financiado</option><option value="ALUGADO">Alugado</option></Select></Field>
        <Field label="Preço do combustível (R$/L)"><Input required inputMode="decimal" value={f.fuelPrice} onChange={set('fuelPrice')} /></Field>
        <Field label="Km por litro (opcional)" hint="Em branco usa a média da categoria"><Input inputMode="decimal" value={f.kmPerLiter} onChange={set('kmPerLiter')} /></Field>
        <Field label="Km rodados por mês"><Input inputMode="numeric" value={f.monthlyKm} onChange={set('monthlyKm')} placeholder="4000" /></Field>
        <Field label="Odômetro atual"><Input inputMode="numeric" value={f.odometer} onChange={set('odometer')} /></Field>
        <div className="flex items-end"><Button type="submit" disabled={mut.isPending} className="w-full">{mut.isPending ? 'Salvando…' : 'Salvar veículo'}</Button></div>
      </form>
      {mut.error && <div className="mt-3"><Notice tone="danger">{errorText(mut.error)}</Notice></div>}
    </Panel>
  );
}

function CostPanel({ v }: { v: Vehicle }) {
  const prof = useGet<{ profile: Profile | null }>(`/vehicles/${v.id}/cost-profile`);
  const consumption = useGet<{ kmPerLiter: number | null; samples: number }>(`/vehicles/${v.id}/consumption`);
  const suggest = useSend<undefined, Suggestion>('POST', `/vehicles/${v.id}/cost-suggestion`, []);
  const confirm = useSend('POST', `/vehicles/${v.id}/cost-profile`, [`/vehicles/${v.id}`, '/copilot', '/dashboard']);
  const [s, setS] = useState<Suggestion | null>(null);
  const p = prof.data?.profile;

  return (
    <Panel>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base">Custo por km</h2>
          <p className="text-xs text-[var(--text-muted)]">Usado pelo Copiloto, pelas metas e pelos relatórios.</p>
        </div>
        <Button variant="ghost" disabled={suggest.isPending} onClick={() => suggest.mutate(undefined, { onSuccess: setS })}>{suggest.isPending ? 'Calculando…' : '✨ Sugerir custo por km'}</Button>
      </div>

      {p ? (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Kpi label="Total / km" value={brl(p.totalPerKm)} sub={<Badge tone={p.origin === 'AI' ? 'accent' : 'muted'}>{p.origin === 'AI' ? 'Sugerido por IA' : p.origin === 'ASSUMPTION' ? 'Premissas' : 'Manual'}</Badge>} />
          <Kpi label="Combustível" value={brl(p.fuelPerKm)} />
          <Kpi label="Manutenção e pneus" value={brl(p.maintenancePerKm)} />
          <Kpi label="Fixos" value={brl(p.fixedPerKm)} />
          <Kpi label="Depreciação" value={brl(p.depreciationPerKm)} />
        </div>
      ) : <div className="mb-4"><Notice tone="warning">Nenhum custo por km confirmado. Clique em “Sugerir custo por km”, revise e confirme.</Notice></div>}

      {consumption.data?.kmPerLiter && <p className="mb-3 text-sm">Consumo real medido pelos abastecimentos: <b>{num(consumption.data.kmPerLiter, 1)} km/l</b>.</p>}
      {suggest.error && <Notice tone="danger">{errorText(suggest.error)}</Notice>}

      {s && (
        <div className="space-y-3 rounded-[12px] border border-[var(--border-soft)] p-4">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="text-[var(--text-primary)]">Sugestão</strong>
            <Badge tone={s.origin === 'AI' ? 'accent' : 'muted'}>{s.origin === 'AI' ? 'Gerada por IA' : 'Premissas da categoria (sem IA)'}</Badge>
          </div>
          <p className="text-sm">{s.rationale}</p>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Kpi label="Total / km" value={brl(s.totalPerKm)} />
            <Kpi label="Combustível" value={brl(s.fuelPerKm)} />
            <Kpi label="Manutenção" value={brl(s.maintenancePerKm)} />
            <Kpi label="Fixos" value={brl(s.fixedPerKm)} />
            <Kpi label="Depreciação" value={brl(s.depreciationPerKm)} />
          </div>
          <p className="text-xs text-[var(--text-muted)]">A IA apenas sugere. Nada muda até você confirmar. Custos fixos cadastrados e preço do combustível entram na conta.</p>
          <div className="flex gap-2">
            <Button disabled={confirm.isPending} onClick={() => confirm.mutate({ fuelPerKm: s.fuelPerKm, maintenancePerKm: s.maintenancePerKm, fixedPerKm: s.fixedPerKm, depreciationPerKm: s.depreciationPerKm, origin: s.origin, rationale: s.rationale } as never, { onSuccess: () => setS(null) })}>Confirmar e usar</Button>
            <Button variant="ghost" onClick={() => setS(null)}>Descartar</Button>
          </div>
          {confirm.error && <Notice tone="danger">{errorText(confirm.error)}</Notice>}
        </div>
      )}
    </Panel>
  );
}

function useVehicleId() {
  const list = useGet<{ items: Vehicle[] }>('/vehicles');
  return { id: list.data?.items[0]?.id ?? null, loading: list.isLoading };
}

function FuelTab() {
  const { id } = useVehicleId();
  const list = useGet<{ items: { id: string; date: string; liters: number; pricePerLiter: number; total: number; odometer: number | null }[] }>('/fuel-entries');
  const [f, setF] = useState({ date: todayYmd(), liters: '', pricePerLiter: '', odometer: '' });
  const save = useSend('POST', '/fuel-entries', ['/fuel-entries', '/metrics', '/dashboard', '/vehicles', '/reports']);
  const del = useSend<string>('DELETE', (x) => `/fuel-entries/${x}`, ['/fuel-entries', '/metrics', '/dashboard', '/reports']);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="space-y-4">
      <Panel>
        <h2 className="mb-3 text-base">Novo abastecimento</h2>
        <form className="grid gap-3 sm:grid-cols-5" onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ vehicleId: id, date: new Date(`${f.date}T12:00:00-03:00`).toISOString(), liters: nn(f.liters), pricePerLiter: nn(f.pricePerLiter), odometer: nn(f.odometer) } as never, { onSuccess: () => setF({ ...f, liters: '', odometer: '' }) });
        }}>
          <Field label="Data"><Input type="date" required value={f.date} onChange={set('date')} /></Field>
          <Field label="Litros"><Input required inputMode="decimal" value={f.liters} onChange={set('liters')} /></Field>
          <Field label="R$/litro"><Input required inputMode="decimal" value={f.pricePerLiter} onChange={set('pricePerLiter')} /></Field>
          <Field label="Odômetro" hint="Para medir o consumo"><Input inputMode="numeric" value={f.odometer} onChange={set('odometer')} /></Field>
          <div className="flex items-end"><Button type="submit" disabled={save.isPending} className="w-full">Lançar</Button></div>
        </form>
        {save.error && <div className="mt-3"><Notice tone="danger">{errorText(save.error)}</Notice></div>}
      </Panel>
      <Panel>
        <DataTable rows={list.data?.items ?? []} empty="Nenhum abastecimento lançado." columns={[
          { header: 'Data', cell: (r) => dateBR(r.date) },
          { header: 'Litros', className: 'num', cell: (r) => num(r.liters, 1) },
          { header: 'R$/L', className: 'num', cell: (r) => brl(r.pricePerLiter) },
          { header: 'Total', className: 'num', cell: (r) => brl(r.total) },
          { header: 'Odômetro', className: 'num', cell: (r) => r.odometer ?? '—' },
          { header: '', cell: (r) => <button onClick={() => window.confirm('Apagar?') && del.mutate(r.id)} className="min-h-9 text-xs text-[var(--danger)] hover:underline">Apagar</button> },
        ]} />
      </Panel>
    </div>
  );
}

function MaintTab() {
  const { id } = useVehicleId();
  const list = useGet<{ items: { id: string; date: string; type: string; description: string | null; amount: number; odometer: number | null; nextDueKm: number | null }[] }>('/maintenance-entries');
  const alerts = useGet<{ items: { type: string; kmLeft: number; nextDueKm: number }[] }>('/maintenance-alerts');
  const [f, setF] = useState({ date: todayYmd(), type: 'OLEO', description: '', amount: '', odometer: '', nextDueKm: '' });
  const save = useSend('POST', '/maintenance-entries', ['/maintenance', '/metrics', '/dashboard', '/reports']);
  const del = useSend<string>('DELETE', (x) => `/maintenance-entries/${x}`, ['/maintenance', '/metrics', '/dashboard', '/reports']);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="space-y-4">
      {alerts.data?.items.map((a) => <Notice key={a.type} tone="warning">Troca de <b>{a.type}</b>: {a.kmLeft <= 0 ? `vencida há ${Math.abs(a.kmLeft)} km` : `faltam ${a.kmLeft} km`} (aos {a.nextDueKm} km).</Notice>)}
      <Panel>
        <h2 className="mb-3 text-base">Nova manutenção</h2>
        <form className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6" onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ vehicleId: id, date: new Date(`${f.date}T12:00:00-03:00`).toISOString(), type: f.type, description: f.description || null, amount: nn(f.amount), odometer: nn(f.odometer), nextDueKm: nn(f.nextDueKm) } as never, { onSuccess: () => setF({ ...f, description: '', amount: '', odometer: '', nextDueKm: '' }) });
        }}>
          <Field label="Data"><Input type="date" required value={f.date} onChange={set('date')} /></Field>
          <Field label="Tipo"><Select value={f.type} onChange={set('type')}><option value="OLEO">Óleo</option><option value="PNEUS">Pneus</option><option value="FREIOS">Freios</option><option value="REVISAO">Revisão</option><option value="CORREIA">Correia</option><option value="OUTROS">Outros</option></Select></Field>
          <Field label="Valor (R$)"><Input required inputMode="decimal" value={f.amount} onChange={set('amount')} /></Field>
          <Field label="Odômetro"><Input inputMode="numeric" value={f.odometer} onChange={set('odometer')} /></Field>
          <Field label="Próxima troca (km)"><Input inputMode="numeric" value={f.nextDueKm} onChange={set('nextDueKm')} /></Field>
          <Field label="Observação"><Input value={f.description} onChange={set('description')} /></Field>
          <div className="sm:col-span-3 lg:col-span-6"><Button type="submit" disabled={save.isPending}>Lançar manutenção</Button></div>
        </form>
        {save.error && <div className="mt-3"><Notice tone="danger">{errorText(save.error)}</Notice></div>}
      </Panel>
      <Panel>
        <DataTable rows={list.data?.items ?? []} empty="Nenhuma manutenção lançada." columns={[
          { header: 'Data', cell: (r) => dateBR(r.date) },
          { header: 'Tipo', cell: (r) => r.type },
          { header: 'Valor', className: 'num', cell: (r) => brl(r.amount) },
          { header: 'Odômetro', className: 'num', cell: (r) => r.odometer ?? '—' },
          { header: 'Próx. troca', className: 'num', cell: (r) => r.nextDueKm ?? '—' },
          { header: '', cell: (r) => <button onClick={() => window.confirm('Apagar?') && del.mutate(r.id)} className="min-h-9 text-xs text-[var(--danger)] hover:underline">Apagar</button> },
        ]} />
      </Panel>
    </div>
  );
}

function FixedTab() {
  const list = useGet<{ items: { id: string; name: string; monthlyAmount: number; active: boolean }[] }>('/fixed-costs');
  const [f, setF] = useState({ name: '', monthlyAmount: '' });
  const save = useSend('POST', '/fixed-costs', ['/fixed-costs', '/metrics', '/dashboard', '/reports']);
  const del = useSend<string>('DELETE', (x) => `/fixed-costs/${x}`, ['/fixed-costs', '/metrics', '/dashboard', '/reports']);
  const total = (list.data?.items ?? []).filter((i) => i.active).reduce((s, i) => s + i.monthlyAmount, 0);
  return (
    <div className="space-y-4">
      <Notice>Custos fixos (aluguel do carro, seguro, financiamento, IPVA…) são rateados por dia nos resultados e entram no custo por km sugerido.</Notice>
      <Panel>
        <form className="grid gap-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate({ name: f.name, monthlyAmount: nn(f.monthlyAmount) } as never, { onSuccess: () => setF({ name: '', monthlyAmount: '' }) }); }}>
          <Field label="Nome"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Aluguel do carro" /></Field>
          <Field label="Valor mensal (R$)"><Input required inputMode="decimal" value={f.monthlyAmount} onChange={(e) => setF({ ...f, monthlyAmount: e.target.value })} /></Field>
          <div className="flex items-end"><Button type="submit" disabled={save.isPending} className="w-full">Adicionar</Button></div>
        </form>
        {save.error && <div className="mt-3"><Notice tone="danger">{errorText(save.error)}</Notice></div>}
      </Panel>
      <Panel>
        <p className="mb-2 text-sm">Total mensal: <b className="text-[var(--text-primary)]">{brl(total)}</b></p>
        <DataTable rows={list.data?.items ?? []} empty="Nenhum custo fixo cadastrado." columns={[
          { header: 'Nome', cell: (r) => r.name },
          { header: 'Mensal', className: 'num', cell: (r) => brl(r.monthlyAmount) },
          { header: '', cell: (r) => <button onClick={() => window.confirm('Apagar?') && del.mutate(r.id)} className="min-h-9 text-xs text-[var(--danger)] hover:underline">Apagar</button> },
        ]} />
      </Panel>
    </div>
  );
}
