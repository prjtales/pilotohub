'use client';

import { useState } from 'react';
import { Button, Field, Input, Kpi, Notice, PageHeader, Panel } from '@/components/ui';
import { errorText, useSend } from '@/hooks/use-api';
import { brl, brlInt, num } from '@/lib/format';

interface Place { label: string; lat: number; lon: number }
interface Sim {
  suggested: number; minimum: number; cost: number; costConfigured: boolean;
  priceBeforeDiscount: number; discountPct: number; discountAmount: number; discountLimited: boolean; discountAvailable: boolean;
  km: number; minutes: number; route: { origin: string; destination: string } | null;
}
type Side = 'origin' | 'destination';

export default function CorridaParticularPage() {
  const [f, setF] = useState({ origin: '', destination: '', km: '', minutes: '', discount: '' });
  const [manual, setManual] = useState(false);
  const [chosen, setChosen] = useState<Record<Side, Place | null>>({ origin: null, destination: null });
  const [options, setOptions] = useState<Record<Side, Place[]>>({ origin: [], destination: [] });
  const [lookupSide, setLookupSide] = useState<Side | null>(null);
  const lookup = useSend<{ query: string }, { items: Place[] }>('POST', '/private-ride/lookup');
  const sim = useSend<Record<string, unknown>, Sim>('POST', '/private-ride/simulate');
  const n = (v: string) => Number(v.replace(',', '.'));

  // digitar de novo desfaz o endereço já confirmado
  const type = (side: Side) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setF({ ...f, [side]: e.target.value });
    setChosen({ ...chosen, [side]: null });
    setOptions({ ...options, [side]: [] });
  };

  function consult(side: Side) {
    setLookupSide(side);
    lookup.mutate({ query: f[side] }, { onSuccess: (r) => {
      // um único resultado já fica confirmado; vários, o motorista escolhe
      if (r.items.length === 1) { setChosen({ ...chosen, [side]: r.items[0] }); setOptions({ ...options, [side]: [] }); }
      else setOptions({ ...options, [side]: r.items });
    } });
  }

  const addressField = (side: Side, label: string, hint: string) => (
    <Field label={label} hint={hint}>
      <div className="flex gap-2">
        <Input required minLength={3} autoComplete="off" value={f[side]} onChange={type(side)} placeholder="Endereço completo ou CEP" />
        <Button type="button" variant="ghost" disabled={f[side].trim().length < 3 || (lookup.isPending && lookupSide === side)} onClick={() => consult(side)}>
          {lookup.isPending && lookupSide === side ? 'Buscando…' : 'Consultar'}
        </Button>
      </div>
      {chosen[side] && <p className="mt-2 text-xs text-[var(--success)]">✔ {chosen[side]!.label}</p>}
      {options[side].length > 0 && (
        <div className="mt-2 space-y-1">
          <p className="text-xs text-[var(--text-muted)]">Qual destes é o endereço certo?</p>
          {options[side].map((o) => (
            <button key={`${o.lat},${o.lon}`} type="button" onClick={() => { setChosen({ ...chosen, [side]: o }); setOptions({ ...options, [side]: [] }); }}
              className="block min-h-11 w-full rounded-[12px] border border-[var(--border)] px-3 py-2 text-left text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-mist)]">
              📍 {o.label}
            </button>
          ))}
        </div>
      )}
    </Field>
  );

  return (
    <>
      <PageHeader kicker="Corrida particular" title="Quanto cobrar" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <form className="space-y-4" onSubmit={(e) => {
            e.preventDefault();
            const discount = n(f.discount) > 0 ? { discountPct: Math.min(50, n(f.discount)) } : {};
            sim.mutate({
              ...discount,
              ...(manual ? { km: n(f.km), minutes: n(f.minutes) } : { origin: chosen.origin ?? f.origin, destination: chosen.destination ?? f.destination }),
            });
          }}>
            {!manual ? (
              <>
                {addressField('origin', 'Origem', 'Digite o endereço ou CEP e clique em Consultar para conferir na internet.')}
                {addressField('destination', 'Destino', 'Mesma coisa: consulte para confirmar o endereço.')}
              </>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Distância (km)"><Input required inputMode="decimal" value={f.km} onChange={(e) => setF({ ...f, km: e.target.value })} /></Field>
                <Field label="Tempo (min)"><Input required inputMode="decimal" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></Field>
              </div>
            )}
            <Field label="Desconto para viagem longa (%)" hint="Opcional. Só vale quando a distância passa de 30 km (máx. 50%). Nunca leva o preço abaixo do mínimo.">
              <Input inputMode="decimal" placeholder="0" value={f.discount} onChange={(e) => setF({ ...f, discount: e.target.value })} />
            </Field>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={sim.isPending}>{sim.isPending ? 'Calculando rota…' : 'Calcular preço'}</Button>
              <button type="button" className="text-sm text-[var(--accent)] underline" onClick={() => { setManual(!manual); sim.reset(); }}>
                {manual ? 'Usar origem e destino' : 'Informar km e tempo manualmente'}
              </button>
            </div>
          </form>
          {lookup.error && <div className="mt-3"><Notice tone="danger">{errorText(lookup.error)}</Notice></div>}
          {sim.error && <div className="mt-3"><Notice tone="danger">{errorText(sim.error)}</Notice></div>}
          <p className="mt-4 text-xs text-[var(--text-muted)]">Endereços, distância e tempo vêm de mapas abertos (OpenStreetMap) e de uma API de CEP, ambos gratuitos. O trânsito do momento não é considerado.</p>
        </Panel>
        {sim.data && (
          <div className="space-y-3">
            {sim.data.route && (
              <Panel>
                <div className="text-xs text-[var(--text-muted)]">Rota encontrada</div>
                <div className="mt-1 text-sm"><b>De:</b> {sim.data.route.origin}</div>
                <div className="text-sm"><b>Para:</b> {sim.data.route.destination}</div>
                <div className="num mt-2 text-sm text-[var(--text-primary)]">{num(sim.data.km, 1)} km · {sim.data.minutes} min</div>
              </Panel>
            )}
            {sim.data.discountPct > 0 && (
              <Notice tone="success">
                Desconto de {sim.data.discountPct}% aplicado (−{brlInt(sim.data.discountAmount)}): de {brlInt(sim.data.priceBeforeDiscount)} para {brlInt(sim.data.suggested)}.
                {sim.data.discountLimited && ' O desconto foi limitado para não ficar abaixo do preço mínimo.'}
              </Notice>
            )}
            {!sim.data.discountAvailable && n(f.discount) > 0 && <Notice tone="warning">O desconto só vale para viagens acima de 30 km (esta tem {num(sim.data.km, 1)} km).</Notice>}
            <div className="grid grid-cols-2 gap-3">
              <Kpi label="Preço sugerido" value={brlInt(sim.data.suggested)} sub="Inteiro, arredondado para cima" tone="success" />
              <Kpi label="Preço mínimo" value={brlInt(sim.data.minimum)} sub="Nunca abaixo de R$ 10 · custo do carro + 30%" />
              <Kpi label="Custo do carro" value={brl(sim.data.cost)} sub={sim.data.costConfigured ? undefined : 'Configure o veículo para um custo real'} />
            </div>
          </div>
        )}
      </div>
    </>
  );
}
