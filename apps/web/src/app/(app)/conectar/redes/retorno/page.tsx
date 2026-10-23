import type { Metadata } from 'next'
import { Suspense } from 'react'
import { ConnectReturn } from '@/components/networks/ConnectReturn'

/** A URL traz o `code` do OAuth: nenhum Referer sai desta página (o proxy também manda o header). */
export const metadata: Metadata = { referrer: 'no-referrer' }

/** Volta do OAuth da rede: conclui a conexão com a sessão da pessoa (nunca na api sozinha). */
export default function ConectarRetornoPage() {
  return (
    // `useSearchParams` fica dentro do Suspense.
    <Suspense>
      <ConnectReturn />
    </Suspense>
  )
}
