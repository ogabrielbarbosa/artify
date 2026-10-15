import type { ReactNode } from 'react'
import { AppShell } from '@/components/shell/AppShell'

/** Shell logado: faixa de superadmin, barra lateral (menu no topo no celular) e indicador de jobs. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>
}
