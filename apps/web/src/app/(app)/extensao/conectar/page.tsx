'use client'

import { useSearchParams } from 'next/navigation'
import { Suspense } from 'react'
import { ConnectExtension } from '@/components/extension/ConnectExtension'
import { extensionIdFrom } from '@/lib/extension'

function Connect() {
  return <ConnectExtension extensionId={extensionIdFrom(useSearchParams().get('ext'))} />
}

/** A extensão abre esta página (`?ext=<id>`) para ganhar a própria sessão; sem item no menu. */
export default function ConectarExtensaoPage() {
  return (
    // `useSearchParams` fica dentro do Suspense.
    <Suspense>
      <Connect />
    </Suspense>
  )
}
