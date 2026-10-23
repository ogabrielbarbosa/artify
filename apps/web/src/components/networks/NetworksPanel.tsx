'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { Alert, Skeleton, useToast } from '@/components/ui'
import { ApiError } from '@/lib/api'
import type { Platform } from '@/lib/platform'
import { CONNECTION_ERRORS, isReturnTo, startConnection, useAvailability, useDisconnect, useNetworks } from '@/lib/queries/networks'
import { useWorkspace } from '@/lib/workspace'
import { NetworkCard } from './NetworkCard'

const NAME: Record<Platform, string> = { instagram: 'Instagram', linkedin: 'LinkedIn' }

/** Corpo de `/conectar/redes`: um cartão por rede, toast da volta do OAuth e aviso do superadmin. */
export function NetworksPanel() {
  const { companyId, companyName, actingAsAdmin } = useWorkspace()
  const availability = useAvailability()
  const networks = useNetworks(companyId)
  const disconnect = useDisconnect(companyId)
  const { toast } = useToast()
  const params = useSearchParams()
  const router = useRouter()
  const path = usePathname()
  const [busy, setBusy] = useState<Platform | null>(null)
  const handled = useRef(false)

  // Volta do OAuth (`?rede=&resultado=&motivo=`): avisa e limpa a query.
  useEffect(() => {
    const resultado = params.get('resultado')
    if (!resultado || handled.current) return
    handled.current = true
    const rede = (params.get('rede') ?? '') as Platform
    if (resultado === 'ok') toast({ tone: 'success', title: `${NAME[rede] ?? 'Rede'} conectado` })
    else toast({ tone: 'error', title: 'Não deu para conectar', description: CONNECTION_ERRORS[params.get('motivo') ?? ''] ?? CONNECTION_ERRORS.internal })
    router.replace(path)
  }, [params, path, router, toast])

  async function connect(platform: Platform) {
    setBusy(platform)
    try {
      // O onboarding (B) manda `?returnTo=/onboarding?passo=7`: a volta do OAuth segue para lá.
      const back = params.get('returnTo')
      await startConnection(platform, isReturnTo(back) ? back : '/conectar/redes')
    } catch (err) {
      setBusy(null)
      toast({
        tone: 'error',
        title: 'Não deu para conectar',
        description: err instanceof ApiError ? (CONNECTION_ERRORS[err.code] ?? err.message) : CONNECTION_ERRORS.internal,
      })
    }
  }

  if (availability.isPending || networks.isPending) return <Skeleton className="h-48 w-full" />
  const data = networks.data
  return (
    <div className="flex flex-col gap-6">
      {actingAsAdmin && (
        <Alert
          tone="info"
          title={`Você está no workspace de ${companyName}`}
          description="A conexão fica neste workspace e usa a conta em que você entrar na rede."
        />
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {(['instagram', 'linkedin'] as const).map((p) => (
          <NetworkCard
            key={p}
            platform={p}
            available={Boolean(availability.data?.[p])}
            connection={data?.connections.find((c) => c.platform === p) ?? null}
            ownAccount={data?.ownAccounts.find((a) => a.platform === p) ?? null}
            scheduledCount={data?.scheduled[p] ?? 0}
            busy={busy === p}
            onConnect={() => void connect(p)}
            onDisconnect={async () => {
              await disconnect.mutateAsync(p)
              toast({ tone: 'success', title: `${NAME[p]} desconectado` })
            }}
          />
        ))}
      </div>
    </div>
  )
}
