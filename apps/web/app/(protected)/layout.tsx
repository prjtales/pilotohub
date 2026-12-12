import type { ReactNode } from 'react';
import { Shell, USER_NAV } from '@/components/ui/shell';

export default function ProtectedLayout({ children }: { children: ReactNode }) {
  return <Shell nav={USER_NAV}>{children}</Shell>;
}
