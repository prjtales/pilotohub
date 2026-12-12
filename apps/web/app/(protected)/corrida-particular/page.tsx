'use client';

import { useEffect, useRef, useState } from 'react';
import { Button, Field, Input, Kpi, Notice, PageHeader, Panel, Tabs } from '@/components/ui';
import { errorText, useSend } from '@/hooks/use-api';
import { brl, num } from '@/lib/format';

interface Sim { suggested: number; minimum: number; cost: number; costConfigured: boolean }

export default function CorridaParticularPage() {
  const [tab, setTab] = useState<'simular' | 'taximetro'>('simular');
  return (
    <>
      <PageHeader kicker="Corrida particular" title="Quanto cobrar" />
      <Tabs value={tab} onChange={setTab} items={[{ id: 'simular', label: 'Simular preço' }, { id: 'taximetro', label: 'Taxímetro' }]} />
      {tab === 'simular' ? <Simulator /> : <Taximeter />}
    </>
  );
}

function Simulator() {
  const [f, setF] = useState({ km: '', minutes: '' });
  const sim = useSend<{ km: number; minutes: number }, Sim>('POST', '/private-ride/simulate');
  const n = (v: string) => Number(v.replace(',', '.'));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); sim.mutate({ km: n(f.km), minutes: n(f.minutes) }); }}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Distância (km)"><Input required inputMode="decimal" value={f.km} onChange={(e) => setF({ ...f, km: e.target.value })} /></Field>
            <Field label="Tempo estimado (min)"><Input required inputMode="decimal" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></Field>
          </div>
          <Button type="submit" disabled={sim.isPending}>Calcular preço</Button>
        </form>
        {sim.error && <div className="mt-3"><Notice tone="danger">{errorText(sim.error)}</Notice></div>}
      </Panel>
      {sim.data && (
        <div className="grid grid-cols-2 gap-3">
          <Kpi label="Preço sugerido" value={brl(sim.data.suggested)} sub="Atende seus mínimos por km e por hora" tone="success" />
          <Kpi label="Preço mínimo" value={brl(sim.data.minimum)} sub="Custo do carro + 30%" />
          <Kpi label="Custo do carro" value={brl(sim.data.cost)} sub={sim.data.costConfigured ? undefined : 'Configure o veículo para um custo real'} />
        </div>
      )}
    </div>
  );
}

function Taximeter() {
  const [tariff, setTariff] = useState({ base: '5', perKm: '2,5', perMin: '0,4' });
  const [running, setRunning] = useState(false);
  const [km, setKm] = useState('0');
  const [secs, setSecs] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);
  const n = (v: string) => Number(v.replace(',', '.')) || 0;
  const total = n(tariff.base) + n(tariff.perKm) * n(km) + n(tariff.perMin) * (secs / 60);

  function toggle() {
    if (running) { if (timer.current) clearInterval(timer.current); setRunning(false); }
    else { timer.current = setInterval(() => setSecs((s) => s + 1), 1000); setRunning(true); }
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel>
        <h2 className="mb-3 text-base">Tarifa</h2>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Bandeirada (R$)"><Input inputMode="decimal" value={tariff.base} onChange={(e) => setTariff({ ...tariff, base: e.target.value })} /></Field>
          <Field label="R$ por km"><Input inputMode="decimal" value={tariff.perKm} onChange={(e) => setTariff({ ...tariff, perKm: e.target.value })} /></Field>
          <Field label="R$ por min"><Input inputMode="decimal" value={tariff.perMin} onChange={(e) => setTariff({ ...tariff, perMin: e.target.value })} /></Field>
        </div>
        <div className="mt-4"><Field label="Km rodados (informe do hodômetro)"><Input inputMode="decimal" value={km} onChange={(e) => setKm(e.target.value)} /></Field></div>
      </Panel>
      <Panel>
        <div className="text-center">
          <div className="text-xs uppercase tracking-[0.14em] text-[var(--text-muted)]">Valor da corrida</div>
          <div className="num my-2 text-5xl text-[var(--text-primary)]" aria-live="polite">{brl(total)}</div>
          <div className="num text-sm">{String(Math.floor(secs / 60)).padStart(2, '0')}:{String(secs % 60).padStart(2, '0')} · {num(n(km), 1)} km</div>
          <div className="mt-4 flex justify-center gap-2">
            <Button onClick={toggle}>{running ? 'Pausar' : secs ? 'Continuar' : 'Iniciar'}</Button>
            <Button variant="ghost" onClick={() => { if (timer.current) clearInterval(timer.current); setRunning(false); setSecs(0); setKm('0'); }}>Zerar</Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
