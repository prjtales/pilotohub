'use client';

import { useState } from 'react';
import { Badge, Button, DataTable, Field, Input, Modal, Notice, PageHeader, Panel, Spinner } from '@/components/ui';
import { errorText, useGet, useSend } from '@/hooks/use-api';

interface Member { id: string; name: string; email: string; role: 'OWNER' | 'USER'; createdAt: string }

export default function UsuariosPage() {
  const me = useGet<{ user: { role: string }; accountType: string }>('/auth/me');
  const allowed = me.data?.user.role === 'OWNER' && me.data.accountType === 'company';
  const list = useGet<{ items: Member[] }>(allowed ? '/users' : null);
  const [edit, setEdit] = useState<Member | 'new' | null>(null);
  const del = useSend<string>('DELETE', (id) => `/users/${id}`, ['/users']);

  if (me.isLoading) return <Spinner />;
  if (!allowed) return <Notice tone="warning">Usuários adicionais estão disponíveis apenas para o titular de contas de empresa.</Notice>;

  return (
    <>
      <PageHeader kicker="Administração" title="Usuários">
        <Button onClick={() => setEdit('new')}>+ Usuário</Button>
      </PageHeader>
      <p className="mb-4 text-sm">Pessoas da sua empresa com acesso ao PilotoHub. Elas entram com e-mail e senha aqui no app; o titular continua entrando pelo SynteraHub. Os usuários adicionais não aparecem no SynteraHub.</p>
      <Panel>
        {list.isLoading ? <Spinner /> : (
          <DataTable rows={list.data?.items ?? []} empty="Nenhum usuário." columns={[
            { header: 'Nome', cell: (u) => <span className="text-[var(--text-primary)]">{u.name}</span> },
            { header: 'E-mail', cell: (u) => u.email },
            { header: 'Perfil', cell: (u) => u.role === 'OWNER' ? <Badge tone="success">Titular</Badge> : <Badge>Usuário</Badge> },
            {
              header: '', cell: (u) => u.role === 'OWNER' ? null : (
                <div className="flex gap-2">
                  <button className="text-[var(--accent)] underline" onClick={() => setEdit(u)}>Editar</button>
                  <button className="text-[var(--danger)] underline" onClick={() => confirm(`Remover ${u.name}? Ele perde o acesso imediatamente.`) && del.mutate(u.id)}>Remover</button>
                </div>
              ),
            },
          ]} />
        )}
      </Panel>
      {edit && <MemberModal key={typeof edit === 'string' ? 'new' : edit.id} member={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function MemberModal({ member, onClose }: { member: Member | null; onClose: () => void }) {
  const [f, setF] = useState({ name: member?.name ?? '', email: member?.email ?? '', password: '' });
  const create = useSend('POST', '/users', ['/users']);
  const update = useSend('PATCH', `/users/${member?.id}`, ['/users']);
  const mut = member ? update : create;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title={member ? 'Editar usuário' : 'Novo usuário'}>
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault();
        const body = member ? { name: f.name, ...(f.password ? { password: f.password } : {}) } : f;
        mut.mutate(body as never, { onSuccess: onClose });
      }}>
        <Field label="Nome"><Input required minLength={2} value={f.name} onChange={set('name')} /></Field>
        <Field label="E-mail" locked={!!member} hint={member ? undefined : 'Será o login do usuário. Não poderá ser alterado.'}><Input type="email" required value={f.email} onChange={set('email')} disabled={!!member} readOnly={!!member} /></Field>
        <Field label={member ? 'Nova senha (opcional)' : 'Senha inicial'} hint="Mínimo 8 caracteres. Repasse ao usuário por um canal seguro."><Input type="password" autoComplete="new-password" required={!member} minLength={8} value={f.password} onChange={set('password')} /></Field>
        {mut.error && <Notice tone="danger">{errorText(mut.error)}</Notice>}
        <Button type="submit" disabled={mut.isPending} className="w-full">{mut.isPending ? 'Salvando…' : 'Salvar'}</Button>
      </form>
    </Modal>
  );
}
