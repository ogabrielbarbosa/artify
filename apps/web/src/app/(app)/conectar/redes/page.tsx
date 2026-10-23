'use client'

import { Suspense } from 'react'
import { ConnectTabs } from '@/components/networks/ConnectTabs'
import { NetworksPanel } from '@/components/networks/NetworksPanel'
import { PageHeader } from '@/components/shell/PageHeader'

/** Conectar as redes pela API oficial (publicar no horário). */
export default function ConectarRedesPage() {
  return (
    <>
      <PageHeader title="Conectar" />
      <ConnectTabs />
      <div className="px-4 pt-4 pb-12 md:px-10 md:pt-8">
        {/* `useSearchParams` (volta do OAuth) fica dentro do Suspense. */}
        <Suspense>
          <NetworksPanel />
        </Suspense>
      </div>
    </>
  )
}
