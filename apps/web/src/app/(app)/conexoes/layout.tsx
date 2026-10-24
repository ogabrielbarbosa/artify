'use client'

import type { ReactNode } from 'react'
import { ConnectionsTabs } from '@/components/connections/ConnectionsTabs'
import { PageHeader } from '@/components/shell/PageHeader'
import { useWorkspace } from '@/lib/workspace'

/** Conexões (F): cabeçalho e abas compartilhados por Minhas redes, Inspiração, Assistente e Coletas. */
export default function ConexoesLayout({ children }: { children: ReactNode }) {
  const { companyName } = useWorkspace()
  return (
    <>
      <PageHeader
        title="Conexões"
        actions={<p className="text-sm text-text-tertiary">Contas, assistente e coletas do projeto {companyName}</p>}
      />
      <ConnectionsTabs />
      {children}
    </>
  )
}
