'use client'

import { Check } from 'lucide-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useState } from 'react'
import { OnboardingShell } from '@/components/onboarding/OnboardingShell'
import { StepOwnAccount, type OwnAccountRef } from '@/components/onboarding/StepOwnAccount'
import { StepRivals } from '@/components/onboarding/StepRivals'
import { StepSubreddits } from '@/components/onboarding/StepSubreddits'
import { AppProviders } from '@/components/shell/AppShell'
import { Button } from '@/components/ui'
import { useWorkspace } from '@/lib/workspace'

const OWN_FORM_ID = 'onboarding-own-account'

/** Onboarding em 3 passos (mapa §2), fora do shell: sem barra lateral. */
export default function OnboardingPage() {
  return (
    <AppProviders>
      {/* useSearchParams numa página estática pede um limite de Suspense. */}
      <Suspense fallback={null}>
        <OnboardingFlow />
      </Suspense>
    </AppProviders>
  )
}

/** `?passo=N` → 1..3 (padrão 1). */
function stepFrom(param: string | null): number {
  const n = Math.trunc(Number(param))
  return Number.isFinite(n) ? Math.min(3, Math.max(1, n || 1)) : 1
}

function OnboardingFlow() {
  const ws = useWorkspace()
  const router = useRouter()
  const params = useSearchParams()
  const step = stepFrom(params.get('passo'))
  // Decide na entrada: com `passo` na URL (recarregou no meio) fica; a conta própria criada no
  // passo 1 também não tira a pessoa do onboarding.
  const [alreadyOnboarded] = useState(() => ws.ownAccount !== null && !params.has('passo'))
  const [own, setOwn] = useState<OwnAccountRef | null>(null)
  const [savingOwn, setSavingOwn] = useState(false)
  const setStep = (n: number) => router.replace(`/onboarding?passo=${n}`)
  // Depois de recarregar, a conta própria vem do /v1/me: voltar ao passo 1 não duplica.
  const currentOwn = own ?? (ws.ownAccount ? { id: ws.ownAccount.id, handle: ws.ownAccount.handle } : null)

  useEffect(() => {
    if (alreadyOnboarded) router.replace('/')
  }, [alreadyOnboarded, router])

  if (alreadyOnboarded) return null

  const finish = () => router.push('/')

  if (step === 1) {
    return (
      <OnboardingShell
        step={1}
        title="Sua conta do Instagram"
        subtitle="Diga qual perfil é o seu. Vamos usar seus posts como base para medir o que performa acima da sua média."
        primary={
          <Button type="submit" form={OWN_FORM_ID} loading={savingOwn}>
            Continuar
          </Button>
        }
      >
        <StepOwnAccount
          formId={OWN_FORM_ID}
          current={currentOwn}
          onPendingChange={setSavingOwn}
          onDone={(account) => {
            setOwn(account)
            setStep(2)
          }}
        />
      </OnboardingShell>
    )
  }

  if (step === 2) {
    return (
      <OnboardingShell
        step={2}
        title="Seus rivais"
        subtitle="Perfis do seu nicho que você quer acompanhar. Os posts deles entram na sua biblioteca, já marcados quando performam acima da média."
        onBack={() => setStep(1)}
        onSkip={() => setStep(3)}
        primary={<Button onClick={() => setStep(3)}>Continuar</Button>}
      >
        <StepRivals />
      </OnboardingShell>
    )
  }

  return (
    <OnboardingShell
      step={3}
      title="Subreddits"
      subtitle="Comunidades onde seu público tira dúvidas e reclama. Os tópicos mais quentes viram ideias de pauta."
      onBack={() => setStep(2)}
      onSkip={finish}
      primary={
        <Button icon={Check} onClick={finish}>
          Concluir
        </Button>
      }
    >
      <StepSubreddits />
    </OnboardingShell>
  )
}
