'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useState } from 'react'
import { ONBOARDING_STEP, OnboardingShell } from '@/components/onboarding/OnboardingShell'
import { StepAssistant } from '@/components/onboarding/StepAssistant'
import { StepBusiness, type BusinessStepNumber } from '@/components/onboarding/StepBusiness'
import { StepConnections } from '@/components/onboarding/StepConnections'
import { StepOwnAccount } from '@/components/onboarding/StepOwnAccount'
import { StepRivals } from '@/components/onboarding/StepRivals'
import { AppProviders } from '@/components/shell/AppShell'
import { Button } from '@/components/ui'
import { useWorkspace } from '@/lib/workspace'

const OWN_FORM_ID = 'onboarding-own-account'

/**
 * Onboarding em 6 passos (`ONBOARDING_STEP`), fora do shell (sem barra lateral): conta, inspiração, os dois
 * blocos do perfil de negócio (negócio e conteúdo), as redes oficiais e o assistente (MCP).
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

const LAST_STEP = ONBOARDING_STEP.assistente

/** `?passo=N` → 1..LAST_STEP (padrão 1); número acima do último (link antigo) cai no último. */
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

  if (step === ONBOARDING_STEP.redes) {
    return (
      <OnboardingShell
        step={ONBOARDING_STEP.redes}
        title="Suas redes"
        subtitle="Conecte o Instagram e o LinkedIn oficiais para o autor.ai publicar no horário e medir alcance, saves e tempo assistido."
        onBack={() => setStep(ONBOARDING_STEP.conteudo)}
        onSkip={() => setStep(ONBOARDING_STEP.assistente)}
        primary={<Button onClick={() => setStep(ONBOARDING_STEP.assistente)}>Continuar</Button>}
      >
        <StepConnections companyId={ws.companyId} />
      </OnboardingShell>
    )
  }

  if (step === LAST_STEP) {
    return (
      <OnboardingShell
        step={LAST_STEP}
        title="Seu assistente"
        subtitle="Conecte o autor.ai ao seu Claude ou ChatGPT. É lá que você vai criar ideias e roteiros."
        onBack={() => setStep(ONBOARDING_STEP.redes)}
        onSkip={finish}
        primary={<Button onClick={finish}>Concluir</Button>}
      >
        <StepAssistant userId={ws.userId} />
      </OnboardingShell>
    )
  }

  if (step === ONBOARDING_STEP.negocio || step === ONBOARDING_STEP.conteudo) {
    const n = step as BusinessStepNumber
    return <StepBusiness step={n} onBack={() => setStep(n - 1)} onDone={() => setStep(n + 1)} />
  }

  if (step === ONBOARDING_STEP.conta) {
    return (
      <OnboardingShell
        step={ONBOARDING_STEP.conta}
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
          onDone={() => setStep(ONBOARDING_STEP.inspiracao)}
        />
      </OnboardingShell>
    )
  }

  return (
    <OnboardingShell
      step={ONBOARDING_STEP.inspiracao}
      title="Seus perfis de inspiração"
      subtitle="Perfis do seu nicho que você quer acompanhar. Os posts deles entram na sua biblioteca, já marcados quando performam acima da média."
      onBack={() => setStep(ONBOARDING_STEP.conta)}
      onSkip={() => setStep(ONBOARDING_STEP.negocio)}
      primary={<Button onClick={() => setStep(ONBOARDING_STEP.negocio)}>Continuar</Button>}
    >
      <StepRivals />
    </OnboardingShell>
  )
}
