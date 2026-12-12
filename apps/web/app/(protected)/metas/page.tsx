'use client';

import { useState } from 'react';
import { Button, Card, Field, Input, Notice, PageHeader, Progress, Spinner } from '@/components/ui';
import { errorText, useGet, useSend } from '@/hooks/use-api';
import { brl } from '@/lib/format';

interface G { period: 'DAILY' | 'WEEKLY' | 'MONTHLY'; target: number; achieved: number; remaining: number; pct: number }
const NAMES = { DAILY: 'Meta diária', WEEKLY: 'Meta semanal', MONTHLY: 'Meta mensal' };

export default function MetasPage() {
  const goals = useGet<{ items: G[] }>('/goals');
  return (
    <>
      <PageHeader kicker="Metas" title="Quanto falta para a meta" />
      <p className="mb-4 text-sm">O progresso é medido sobre o seu <b>líquido</b> (ganhos menos gastos) no período.</p>
      {goals.isLoading ? <Spinner /> : (
        <div className="grid gap-3 md:grid-cols-3">
          {goals.data?.items.map((g) => <GoalCard key={g.period} g={g} />)}
        </div>
      )}
    </>
  );
}

function GoalCard({ g }: { g: G }) {
  const [v, setV] = useState(g.target ? String(g.target) : '');
  const save = useSend('PUT', '/goals', ['/goals', '/dashboard']);
  const del = useSend('DELETE', `/goals/${g.period}`, ['/goals', '/dashboard']);
  return (
    <Card>
      <h2 className="mb-1 text-base">{NAMES[g.period]}</h2>
      {g.target > 0 ? (
        <>
          <div className="num mb-2 text-2xl text-[var(--text-primary)]">{g.pct}%</div>
          <Progress pct={g.pct} />
          <p className="mt-2 text-xs text-[var(--text-muted)]">{brl(Math.max(0, g.achieved))} de {brl(g.target)} · faltam {brl(g.remaining)}</p>
        </>
      ) : <p className="mb-2 text-sm text-[var(--text-muted)]">Sem meta definida.</p>}
      <div className="mt-3 space-y-2">
        <Field label="Valor da meta (R$)"><Input inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} /></Field>
        {save.error && <Notice tone="danger">{errorText(save.error)}</Notice>}
        <div className="flex gap-2">
          <Button small disabled={save.isPending || !v} onClick={() => save.mutate({ period: g.period, amount: Number(v.replace(',', '.')) } as never)}>Salvar</Button>
          {g.target > 0 && <Button small variant="ghost" onClick={() => { del.mutate(undefined as never); setV(''); }}>Remover</Button>}
        </div>
      </div>
    </Card>
  );
}
