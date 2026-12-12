'use client';

import { Badge, Button, Card, Notice, PageHeader, Panel, Spinner } from '@/components/ui';
import { useGet } from '@/hooks/use-api';
import { dateBR } from '@/lib/format';
import { AccountForm } from '@/components/account-form';

interface Sub {
  status: string; active: boolean; allowed: boolean; reason: string | null; planCode: string | null; trialEndsAt: string | null; daysLeft: number | null;
  nextDueDate: string | null; plans: { code: string; name: string; price: number; cycle: string }[]; plansSource: string; portalUrl: string | null;
}

export default function AssinaturaPage() {
  const { data: s, isLoading } = useGet<Sub>('/subscription');
  if (isLoading || !s) return <Spinner />;
  const statusLabel = { TRIAL: 'Período de teste', ACTIVE: 'Assinatura ativa', SUSPENDED: 'Assinatura suspensa', CANCELED: 'Assinatura cancelada' }[s.status] ?? s.status;

  return (
    <>
      <PageHeader kicker="Assinatura" title="Plano e conta" />

      {/* 1. Status atual */}
      <Panel className="mb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg">{s.planCode ? `Plano ${s.planCode}` : s.status === 'TRIAL' ? 'Teste grátis' : 'Sem plano'}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge tone={s.active ? 'success' : s.allowed ? 'accent' : 'danger'}>{s.active ? 'Assinatura ativa' : s.allowed ? 'Em teste' : 'Assinatura inativa'}</Badge>
              <span className="text-sm">{statusLabel}</span>
            </div>
            <p className="mt-2 text-sm">
              {s.status === 'TRIAL' && s.trialEndsAt && (s.allowed ? `Teste até ${dateBR(s.trialEndsAt)} (${s.daysLeft} dia(s) restantes).` : `Teste encerrado em ${dateBR(s.trialEndsAt)}.`)}
              {s.active && `Próxima cobrança em ${dateBR(s.nextDueDate)}.`}
            </p>
          </div>
          {s.portalUrl ? (
            <a href={s.portalUrl} target="_blank" rel="noreferrer"><Button>Gerenciar assinatura</Button></a>
          ) : (
            <Button disabled title="Portal do SynteraHub ainda não configurado (HUB_PORTAL_URL)">Gerenciar assinatura</Button>
          )}
        </div>
        {!s.allowed && <div className="mt-4"><Notice tone="danger">O acesso às telas de ganhos, custos e Copiloto está bloqueado até a assinatura ficar ativa.</Notice></div>}
      </Panel>

      {/* 2. Planos disponíveis */}
      <h2 className="mb-2 mt-6 text-base">Planos disponíveis</h2>
      {s.plans.length === 0 ? (
        <Panel className="mb-4"><p className="text-sm">Os planos e preços do PilotoHub são definidos no catálogo do <b>SynteraHub</b> (mensal com opção anual). {s.portalUrl ? <>Contrate ou altere pelo <a href={s.portalUrl} target="_blank" rel="noreferrer" className="text-[var(--accent)] underline">portal do SynteraHub</a>.</> : 'A integração com o catálogo ainda não está configurada neste ambiente.'}</p></Panel>
      ) : (
        <div className="mb-4 grid gap-3 md:grid-cols-2">
          {s.plans.map((p) => <Card key={p.code}><h3 className="text-base">{p.name}</h3><div className="num text-2xl text-[var(--text-primary)]">R$ {p.price}</div></Card>)}
        </div>
      )}

      {/* 3. Selo de pagamento seguro */}
      <Panel className="mb-4">
        <h3 className="mb-3 text-base">🛡️ Pagamento 100% seguro</h3>
        <div className="grid gap-2 text-sm sm:grid-cols-2">
          <div>⭐ Nota máxima no Reclame Aqui — Asaas, instituição regulamentada</div>
          <div>🏦 Autorizado pelo BACEN — código 461</div>
          <div>🔐 Certificação PCI DSS — dados do cartão nunca passam pelos nossos servidores</div>
          <div>🔒 SSL 256-bit — conexão criptografada</div>
        </div>
        <div className="mt-3 flex gap-3 text-sm"><span>⚡ Pix</span><span>💳 Cartão</span><span>📄 Boleto</span></div>
      </Panel>

      {/* 4. Dados da conta */}
      <h2 className="mb-2 mt-6 text-base">Dados da conta</h2>
      <AccountForm />
    </>
  );
}
