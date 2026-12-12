'use client';

import { Kpi, Notice, PageHeader, Spinner } from '@/components/ui';
import { useAdminGet } from '@/hooks/use-api';

interface Stats { users: number; tenants: number; activeSubscribers: number; inTrial: number; trialExpired: number; trips: number; supportTickets: number }

export default function AdminHome() {
  const { data, isLoading, error } = useAdminGet<Stats>('/admin/stats');
  if (isLoading) return <Spinner />;
  if (error || !data) return <Notice tone="danger">Não foi possível carregar as estatísticas.</Notice>;
  return (
    <>
      <PageHeader kicker="Admin" title="Estatísticas" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Usuários" value={String(data.users)} />
        <Kpi label="Tenants" value={String(data.tenants)} />
        <Kpi label="Assinantes ativos" value={String(data.activeSubscribers)} tone="success" />
        <Kpi label="Em teste" value={String(data.inTrial)} />
        <Kpi label="Testes expirados" value={String(data.trialExpired)} />
        <Kpi label="Corridas registradas" value={String(data.trips)} />
        <Kpi label="Chamados de suporte" value={String(data.supportTickets)} />
      </div>
    </>
  );
}
