'use client'

import { isBusinessProfileFilled } from '@repo/core/business-profile'
import { ArrowRight, Sparkles, X } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { Alert, Button } from '@/components/ui'
import { useBusinessProfile } from '@/lib/queries/business-profile'
import { useWorkspace } from '@/lib/workspace'

const dismissKey = (companyId: string) => `autorai:business-banner-dismissed:${companyId}`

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
    // Sem armazenamento o banner só some nesta visita.
  }
}

/** Home: convite para completar o perfil de negócio (o que faz e público) enquanto faltar; pode ser fechado. */
export function BusinessProfileBanner() {
  const { companyId } = useWorkspace()
  const profile = useBusinessProfile()
  // Guarda a company em que foi fechado: trocar de workspace relê o estado daquela company.
  const [dismissedIn, setDismissedIn] = useState<string | null>(null)
  const dismissed = dismissedIn === companyId || readDismissed(companyId)

  if (!profile.data || isBusinessProfileFilled(profile.data) || dismissed) return null

  return (
    <Alert
      tone="info"
      icon={Sparkles}
      title="Complete seu perfil de negócio"
      description="Seu assistente escreve melhor quando sabe o que você faz, para quem e como você fala."
      action={
        <div className="flex items-center gap-2">
          <Button asChild size="sm" icon={ArrowRight}>
            <Link href="/configuracoes#meu-negocio">Completar perfil</Link>
          </Button>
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
      }
    />
  )
}
