import type { ReactNode } from 'react';
import { ADMIN_NAV, Shell } from '@/components/ui/shell';

export default function AdminPanelLayout({ children }: { children: ReactNode }) {
  return <Shell nav={ADMIN_NAV} admin>{children}</Shell>;
}
