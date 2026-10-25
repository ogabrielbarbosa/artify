'use client'

import type { ReactNode } from 'react'
import { ConnectionsTabs } from '@/components/connections/ConnectionsTabs'
import { PageHeader } from '@/components/shell/PageHeader'

/** Conexões (F): cabeçalho e abas compartilhados por Minhas redes, Inspiração, Assistente e Coletas. */
export default function ConexoesLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeader title="Conexões" />
      <ConnectionsTabs />
      {children}
    </>
  )
}
