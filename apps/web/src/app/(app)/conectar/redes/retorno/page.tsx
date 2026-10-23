'use client'

import { Suspense } from 'react'
import { ConnectReturn } from '@/components/networks/ConnectReturn'

/** Volta do OAuth da rede: conclui a conexão com a sessão da pessoa (nunca na api sozinha). */
export default function ConectarRetornoPage() {
  return (
    // `useSearchParams` fica dentro do Suspense.
    <Suspense>
      <ConnectReturn />
    </Suspense>
  )
}
