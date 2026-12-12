'use client';

import { useState } from 'react';
import { Badge, DataTable, Input, PageHeader, Panel, Spinner } from '@/components/ui';
import { useAdminGet } from '@/hooks/use-api';
import { dateBR } from '@/lib/format';

interface T { id: string; name: string; email: string; status: string; planCode: string | null; trialEndsAt: string | null; createdAt: string }

export default function AdminUsuarios() {
  const [q, setQ] = useState('');
  const { data, isLoading } = useAdminGet<{ items: T[] }>(`/admin/tenants${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  const tone = (s: string) => (s === 'ACTIVE' ? 'success' : s === 'TRIAL' ? 'accent' : 'danger');
  return (
    <>
      <PageHeader kicker="Admin" title="Usuários">
        <div style={{ width: 260 }}><Input placeholder="Buscar por nome ou e-mail" aria-label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </PageHeader>
      <Panel>
        {isLoading ? <Spinner /> : (
          <DataTable rows={data?.items ?? []} empty="Nenhum usuário encontrado." columns={[
            { header: 'Nome', cell: (r) => r.name },
            { header: 'E-mail', cell: (r) => r.email },
            { header: 'Plano', cell: (r) => r.planCode ?? '—' },
            { header: 'Status', cell: (r) => <Badge tone={tone(r.status)}>{r.status}</Badge> },
            { header: 'Cadastro', cell: (r) => dateBR(r.createdAt) },
          ]} />
        )}
      </Panel>
    </>
  );
}
