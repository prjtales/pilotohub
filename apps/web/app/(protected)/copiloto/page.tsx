'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Badge, Button, Field, Input, Notice, PageHeader, Panel, Spinner } from '@/components/ui';
import { errorText, useGet, useSend } from '@/hooks/use-api';
import { brl } from '@/lib/format';

interface Cfg { minPerKm: number; minPerHour: number; warnTolerancePct: number; activeApps: string[]; costPerKm: number; costConfigured: boolean; costOrigin: string | null }
interface Ev { verdict: 'BOA' | 'ATENCAO' | 'RUIM'; perKm: number; perHour: number; cost: number; profit: number; profitPct: number; reasons: string[]; costConfigured: boolean }
const APPS = ['UBER', '99', 'INDRIVE', 'IFOOD'];
const tone = { BOA: 'var(--success)', ATENCAO: 'var(--warning)', RUIM: 'var(--danger)' } as const;
const label = { BOA: 'BOA', ATENCAO: 'ATENÇÃO', RUIM: 'RUIM' } as const;

export default function CopilotoPage() {
  const cfg = useGet<Cfg>('/copilot/config');
  const [f, setF] = useState({ minPerKm: '', minPerHour: '', warnTolerancePct: '', activeApps: [] as string[] });
  useEffect(() => {
    if (cfg.data) setF({ minPerKm: String(cfg.data.minPerKm), minPerHour: String(cfg.data.minPerHour), warnTolerancePct: String(cfg.data.warnTolerancePct), activeApps: cfg.data.activeApps });
  }, [cfg.data]);
  const save = useSend('PUT', '/copilot/settings', ['/copilot']);

  if (cfg.isLoading) return <Spinner />;
  const n = (v: string) => Number(v.replace(',', '.'));
  return (
    <>
      <PageHeader kicker="Copiloto" title="Veja se a corrida vale a pena" />
      {!cfg.data?.costConfigured && <div className="mb-4"><Notice tone="warning">Sem custo por km o veredito ignora o custo do carro. <Link href="/veiculo" className="font-medium text-[var(--accent)] underline">Configurar agora</Link></Notice></div>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <h2 className="mb-1 text-base">Seus mínimos</h2>
          <p className="mb-4 text-xs text-[var(--text-muted)]">O app Android baixa estes valores e calcula no aparelho, em menos de 1 segundo.</p>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ minPerKm: n(f.minPerKm), minPerHour: n(f.minPerHour), warnTolerancePct: Math.round(n(f.warnTolerancePct)), activeApps: f.activeApps } as never); }}>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Mínimo R$/km"><Input required inputMode="decimal" value={f.minPerKm} onChange={(e) => setF({ ...f, minPerKm: e.target.value })} /></Field>
              <Field label="Mínimo R$/hora"><Input required inputMode="decimal" value={f.minPerHour} onChange={(e) => setF({ ...f, minPerHour: e.target.value })} /></Field>
              <Field label="Tolerância (%)" hint="Faixa de “atenção”"><Input required inputMode="numeric" value={f.warnTolerancePct} onChange={(e) => setF({ ...f, warnTolerancePct: e.target.value })} /></Field>
            </div>
            <fieldset>
              <legend className="mb-1 text-xs font-medium text-[var(--text-secondary)]">Apps monitorados</legend>
              <div className="flex flex-wrap gap-2">
                {APPS.map((a) => {
                  const on = f.activeApps.includes(a);
                  return <button type="button" key={a} aria-pressed={on} onClick={() => setF({ ...f, activeApps: on ? f.activeApps.filter((x) => x !== a) : [...f.activeApps, a] })} className={`min-h-11 rounded-full border px-4 text-sm transition-colors duration-200 ${on ? 'border-[var(--accent)] bg-[var(--accent-mist)] text-[var(--accent)]' : 'border-[var(--border)] text-[var(--text-secondary)]'}`}>{a}</button>;
                })}
              </div>
            </fieldset>
            {save.error && <Notice tone="danger">{errorText(save.error)}</Notice>}
            {save.isSuccess && <Notice tone="success">Configuração salva.</Notice>}
            <Button type="submit" disabled={save.isPending}>Salvar</Button>
          </form>
          <p className="mt-4 text-sm">Custo do carro: <b className="text-[var(--text-primary)]">{brl(cfg.data?.costPerKm)}/km</b> {cfg.data?.costOrigin && <Badge tone="muted">{cfg.data.costOrigin}</Badge>}</p>
        </Panel>
        <Tester />
      </div>

      <Panel className="mt-4">
        <h2 className="mb-2 text-base">App Android (Copiloto)</h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Instale o APK no seu celular (pasta <code>apps/android</code> do projeto — veja o README).</li>
          <li>Entre com o mesmo e-mail e senha do portal.</li>
          <li>Ative o serviço de acessibilidade “PilotoHub Copiloto”. O selo aparece sobre o app do motorista.</li>
          <li>Abra o Uber/99: a oferta ganha um selo <b>Boa</b>, <b>Atenção</b> ou <b>Ruim</b>. O app só mostra o veredito — nunca aceita nem recusa corrida.</li>
        </ol>
      </Panel>
    </>
  );
}

function Tester() {
  const [f, setF] = useState({ amount: '28,10', km: '9,2', minutes: '24' });
  const ev = useSend<{ amount: number; km: number; minutes: number }, Ev>('POST', '/copilot/evaluate');
  const n = (v: string) => Number(v.replace(',', '.'));
  const r = ev.data;
  return (
    <Panel>
      <h2 className="mb-1 text-base">Teste você</h2>
      <p className="mb-4 text-xs text-[var(--text-muted)]">Simule uma oferta com a mesma regra do app Android.</p>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); ev.mutate({ amount: n(f.amount), km: n(f.km), minutes: n(f.minutes) }); }}>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Valor (R$)"><Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
          <Field label="Distância (km)"><Input inputMode="decimal" value={f.km} onChange={(e) => setF({ ...f, km: e.target.value })} /></Field>
          <Field label="Tempo (min)"><Input inputMode="decimal" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></Field>
        </div>
        <Button type="submit" disabled={ev.isPending}>Avaliar corrida</Button>
      </form>
      {ev.error && <div className="mt-3"><Notice tone="danger">{errorText(ev.error)}</Notice></div>}
      {r && (
        <div className="mt-4 rounded-[16px] border p-4" style={{ borderColor: tone[r.verdict] }} aria-live="polite">
          <div className="flex items-center justify-between">
            <span className="font-display text-2xl font-semibold" style={{ color: tone[r.verdict] }}>{label[r.verdict]}</span>
            <span className="num text-sm">Lucro {r.profitPct}% · {brl(r.profit)}</span>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div><div className="text-[11px] text-[var(--text-muted)]">R$/km</div><div className="num text-lg text-[var(--text-primary)]">{brl(r.perKm)}</div></div>
            <div><div className="text-[11px] text-[var(--text-muted)]">R$/hora</div><div className="num text-lg text-[var(--text-primary)]">{brl(r.perHour)}</div></div>
            <div><div className="text-[11px] text-[var(--text-muted)]">Custo do carro</div><div className="num text-lg text-[var(--text-primary)]">{brl(r.cost)}</div></div>
          </div>
          <ul className="mt-3 list-disc pl-5 text-xs">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      )}
    </Panel>
  );
}
