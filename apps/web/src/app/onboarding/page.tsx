'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useState } from 'react'
import { OnboardingShell } from '@/components/onboarding/OnboardingShell'
import { StepBusiness, type BusinessStepNumber } from '@/components/onboarding/StepBusiness'
import { StepOwnAccount } from '@/components/onboarding/StepOwnAccount'
import { StepRivals } from '@/components/onboarding/StepRivals'
import { AppProviders } from '@/components/shell/AppShell'
import { Button } from '@/components/ui'
import { useWorkspace } from '@/lib/workspace'

const OWN_FORM_ID = 'onboarding-own-account'

/**
 * Onboarding em 6 passos, fora do shell (sem barra lateral): redes, inspiração e os quatro blocos do
 * perfil de negócio (negócio, público, voz e momento).
 */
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

const LAST_STEP = 6

/** `?passo=N` → 1..6 (padrão 1). */
function stepFrom(param: string | null): number {
  const n = Math.trunc(Number(param))
  return Number.isFinite(n) ? Math.min(LAST_STEP, Math.max(1, n || 1)) : 1
}

function OnboardingFlow() {
  const ws = useWorkspace()
  const router = useRouter()
  const params = useSearchParams()
  const step = stepFrom(params.get('passo'))
  // Decide na entrada: com `passo` na URL (recarregou no meio) fica; a conta própria criada no
  // passo 1 também não tira a pessoa do onboarding.
  const [alreadyOnboarded] = useState(() => ws.ownAccount !== null && !params.has('passo'))
  const [savingOwn, setSavingOwn] = useState(false)
  const setStep = (n: number) => router.replace(`/onboarding?passo=${n}`)

  useEffect(() => {
    if (alreadyOnboarded) router.replace('/')
  }, [alreadyOnboarded, router])

  if (alreadyOnboarded) return null

  const finish = () => router.push('/')

  if (step >= 3) {
    const n = step as BusinessStepNumber
    return (
      <StepBusiness
        step={n}
        onBack={() => setStep(n - 1)}
        onDone={() => (n === LAST_STEP ? finish() : setStep(n + 1))}
      />
    )
  }

  if (step === 1) {
    return (
      <OnboardingShell
        step={1}
        title="Conecte suas redes"
        subtitle="Informe seu Instagram e/ou seu LinkedIn (ao menos um). Vamos usar seus posts como base para medir o que performa acima da sua média."
        primary={
          <Button type="submit" form={OWN_FORM_ID} loading={savingOwn}>
            Continuar
          </Button>
        }
      >
        <StepOwnAccount
          formId={OWN_FORM_ID}
          onPendingChange={setSavingOwn}
          onDone={() => setStep(2)}
        />
      </OnboardingShell>
    )
  }

  return (
    <OnboardingShell
      step={2}
      title="Seus perfis de inspiração"
      subtitle="Perfis do seu nicho que você quer acompanhar. Os posts deles entram na sua biblioteca, já marcados quando performam acima da média."
      onBack={() => setStep(1)}
      onSkip={() => setStep(3)}
      primary={<Button onClick={() => setStep(3)}>Continuar</Button>}
    >
      <StepRivals />
    </OnboardingShell>
  )
}
