'use client'

import { isBusinessProfileFilled } from '@repo/core/business-profile'
import { CircleCheck, Circle, X } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { ONBOARDING_STEP, onboardingHref } from '@/components/onboarding/OnboardingShell'
import { Button } from '@/components/ui'
import { useBusinessProfile } from '@/lib/queries/business-profile'
import { usePlatformConnections } from '@/lib/queries/connections'
import { useAssistantStatus } from '@/lib/queries/oauth'
import { useWorkspace } from '@/lib/workspace'

const dismissKey = (companyId: string) => `autor:setup-checklist:${companyId}`

// O localStorage pode não existir (servidor) ou lançar (navegação privada, site bloqueado).
function readDismissed(companyId: string): boolean {
  try {
    return window.localStorage.getItem(dismissKey(companyId)) === '1'
  } catch {
    return false
  }
}

function writeDismissed(companyId: string) {
  try {
    window.localStorage.setItem(dismissKey(companyId), '1')
  } catch {
    // Sem armazenamento o checklist só some nesta visita.
  }
}

type Item = { label: string; href: string; done: boolean }

/**
 * Home: o que falta para deixar tudo pronto (perfil de negócio, assistente conectado e, quando D estiver
 * no ar, as redes oficiais). Some quando tudo está feito, quando a pessoa fecha ou para o superadmin
 * dentro de outra company (os status são do `profile_id` dele).
 */
export function SetupChecklist() {
  const { companyId, userId, actingAsAdmin } = useWorkspace()
  const [dismissedIn, setDismissedIn] = useState<string | null>(null)
  const hidden = actingAsAdmin || dismissedIn === companyId || readDismissed(companyId)
  const profile = useBusinessProfile()
  // Escondido não consulta o Auth nem a auditoria; visível, lê uma vez (sem polling na home).
  const assistant = useAssistantStatus(userId, { enabled: !hidden, poll: false })
  const networks = usePlatformConnections(companyId, { enabled: !hidden })

  if (hidden) return null
  if (!profile.data || assistant.isPending || networks.isPending) return null

  const items: Item[] = [
    { label: 'Perfil de negócio', href: '/configuracoes#meu-negocio', done: isBusinessProfileFilled(profile.data) },
    { label: 'Assistente conectado', href: onboardingHref(ONBOARDING_STEP.assistente), done: assistant.data?.state === 'connected' },
  ]
  const n = networks.data
  if (n?.state === 'ready')
    items.push({
      label: 'Redes conectadas',
      href: onboardingHref(ONBOARDING_STEP.redes),
      done: n.instagram === 'active' || n.linkedin === 'active',
    })
  if (items.every((i) => i.done)) return null

  return (
    <section aria-label="Deixe tudo pronto" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-body font-medium text-text-primary">Deixe tudo pronto para criar</h2>
          <p className="text-sm text-text-secondary">Faltam poucos passos para seu assistente escrever com a sua cara.</p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          icon={X}
          aria-label="Fechar"
          onClick={() => {
            writeDismissed(companyId)
            setDismissedIn(companyId)
          }}
        />
      </div>
      <ul className="flex flex-col gap-1">
        {items.map((i) => (
          <li key={i.href}>
            <Link
              href={i.href}
              data-done={String(i.done)}
              className="flex items-center gap-2 rounded-xs py-1 text-sm text-text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring data-[done=true]:text-text-tertiary data-[done=true]:line-through"
            >
              {i.done ? (
                <CircleCheck aria-hidden className="size-4 text-success" />
              ) : (
                <Circle aria-hidden className="size-4 text-text-tertiary" />
              )}
              {i.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
