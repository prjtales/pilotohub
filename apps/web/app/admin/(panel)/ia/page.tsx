'use client';

import { useState } from 'react';
import { Badge, Button, Field, Input, Notice, PageHeader, Panel, Select, Spinner, Textarea } from '@/components/ui';
import { errorText, useAdminGet, useSend } from '@/hooks/use-api';

interface Agent { id: string; slug: string; name: string; purpose: string; provider: string; model: string; instructions: string; temperature: number | null; isActive: boolean; apiKeyConfigured: boolean; apiKeyLast4: string | null }

export default function AdminIa() {
  const { data, isLoading } = useAdminGet<{ items: Agent[]; catalog: Record<string, string[]> }>('/admin/ai-agents');
  return (
    <>
      <PageHeader kicker="Admin" title="Agentes de IA do produto" />
      <p className="mb-4 text-sm">A chave é <b>global do produto</b>: os motoristas não veem nem informam chave. Ela é cifrada no banco e nunca volta para a tela.</p>
      {isLoading && <Spinner />}
      <div className="space-y-4">{data?.items.map((a) => <AgentCard key={a.id} a={a} models={data.catalog[a.purpose] ?? []} />)}</div>
    </>
  );
}

function AgentCard({ a, models }: { a: Agent; models: string[] }) {
  const [f, setF] = useState({ model: a.model, instructions: a.instructions, temperature: String(a.temperature ?? ''), isActive: a.isActive, apiKey: '' });
  const save = useSend('PUT', `/admin/ai-agents/${a.id}`, ['/admin/ai-agents'], true);
  const test = useSend('POST', `/admin/ai-agents/${a.id}/test`, [], true);
  return (
    <Panel>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-base">{a.name}</h2>
        <Badge tone="muted">{a.slug}</Badge>
        <Badge tone={a.apiKeyConfigured ? 'success' : 'warning'}>{a.apiKeyConfigured ? `Chave •••• ${a.apiKeyLast4}` : 'Pendente de configuração'}</Badge>
      </div>
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ model: f.model, instructions: f.instructions, temperature: f.temperature === '' ? null : Number(f.temperature.replace(',', '.')), isActive: f.isActive, ...(f.apiKey ? { apiKey: f.apiKey } : {}) } as never, { onSuccess: () => setF({ ...f, apiKey: '' }) });
      }}>
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Modelo"><Select value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })}>{models.map((m) => <option key={m}>{m}</option>)}</Select></Field>
          <Field label="Temperatura"><Input inputMode="decimal" value={f.temperature} onChange={(e) => setF({ ...f, temperature: e.target.value })} /></Field>
          <Field label="Chave da API (GROQ)" hint="Em branco mantém a chave atual."><Input type="password" autoComplete="off" value={f.apiKey} onChange={(e) => setF({ ...f, apiKey: e.target.value })} placeholder={a.apiKeyConfigured ? '•••••••• (salva)' : 'gsk_…'} /></Field>
        </div>
        <Field label="Instruções do agente"><Textarea rows={8} maxLength={8000} value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} /></Field>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> Agente ativo</label>
        {save.error && <Notice tone="danger">{errorText(save.error)}</Notice>}
        {save.isSuccess && <Notice tone="success">Salvo.</Notice>}
        {test.error && <Notice tone="danger">{errorText(test.error)}</Notice>}
        {test.isSuccess && <Notice tone="success">Agente respondeu com sucesso.</Notice>}
        <div className="flex gap-2">
          <Button type="submit" disabled={save.isPending}>Salvar</Button>
          <Button type="button" variant="ghost" disabled={test.isPending} onClick={() => test.mutate(undefined as never)}>Testar agente</Button>
        </div>
      </form>
    </Panel>
  );
}
