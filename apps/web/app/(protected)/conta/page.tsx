'use client';

import { PageHeader } from '@/components/ui';
import { AccountForm } from '@/components/account-form';

export default function ContaPage() {
  return (
    <>
      <PageHeader kicker="Conta" title="Dados da conta" />
      <AccountForm />
    </>
  );
}
