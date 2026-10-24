'use client'

import { ArrowRight } from 'lucide-react'
import Link from 'next/link'
import { Alert, Badge, Button, PlatformIcon, Skeleton } from '@/components/ui'
import { ONBOARDING_STEP, onboardingHref } from './OnboardingShell'
import { LABELS } from '@/lib/labels'
import type { Platform } from '@/lib/platform'
import { usePlatformConnections } from '@/lib/queries/connections'

/** Página de conexão de D; depois do callback volta para este passo. */
export const CONNECT_NETWORKS_HREF = `/conectar/redes?returnTo=${encodeURIComponent(onboardingHref(ONBOARDING_STEP.redes))}`

const NETWORKS: Platform[] = ['instagram', 'linkedin']

function statusOf(status: string | null): { label: string; tone: 'success' | 'warning' | 'neutral' } {
  if (status === 'active') return { label: 'Conectado', tone: 'success' }
  if (status) return { label: 'Reconectar', tone: 'warning' }
  return { label: 'Não conectado', tone: 'neutral' }
}

/**
 * Passo de redes do onboarding: status das conexões oficiais (view `platform_connection_public` de D). Sem a
 * view, "em breve"; o status é informativo e nunca prende a pessoa no passo.
 */
export function StepConnections({ companyId }: { companyId: string }) {
  const q = usePlatformConnections(companyId)

  if (q.isPending) return <Skeleton className="h-32 w-full" />
  if (q.isError)
    return (
      <Alert
        tone="error"
        title="Não deu para carregar o status"
        action={
          <Button size="sm" variant="secondary" onClick={() => void q.refetch()}>
            Tentar de novo
          </Button>
        }
      />
    )
  if (q.data.state === 'unavailable')
    return (
      <Alert
        tone="info"
        title="Em breve: conexão oficial com Instagram e LinkedIn. Por enquanto seguimos pelo perfil que você informou no passo 1."
      />
    )

  const data = q.data
  return (
    <ul className="flex flex-col">
      {NETWORKS.map((p) => {
        const s = statusOf(data[p])
        return (
          <li key={p} aria-label={LABELS.platform[p]} className="flex items-center gap-3 border-b border-border py-4">
            <PlatformIcon platform={p} className="size-5 shrink-0" />
            <span className="flex-1 text-body font-medium text-text-primary">{LABELS.platform[p]}</span>
            <Badge tone={s.tone} size="sm">
              {s.label}
            </Badge>
            {s.label !== 'Conectado' && (
              <Button asChild size="sm" icon={ArrowRight}>
                <Link href={CONNECT_NETWORKS_HREF}>Conectar</Link>
              </Button>
            )}
          </li>
        )
      })}
    </ul>
  )
}
