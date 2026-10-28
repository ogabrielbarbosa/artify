'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useState } from 'react'
import { ONBOARDING_STEP, OnboardingShell } from '@/components/onboarding/OnboardingShell'
import { StepAssistant } from '@/components/onboarding/StepAssistant'
import { StepBusiness, type BusinessStepNumber } from '@/components/onboarding/StepBusiness'
import { StepNetworks } from '@/components/onboarding/StepNetworks'
import { StepRivals } from '@/components/onboarding/StepRivals'
import { AppProviders } from '@/components/shell/AppShell'
import { Button } from '@/components/ui'
import { useAccounts } from '@/lib/queries/connections'
import { useNetworks } from '@/lib/queries/networks'
import { APP_HOME } from '@/lib/safe-next'
import { useWorkspace } from '@/lib/workspace'

/**
 * Onboarding em 5 passos (`ONBOARDING_STEP`), fora do shell (sem barra lateral): as redes (conexão
 * oficial ou o @/link, F), inspiração, os dois blocos do perfil de negócio (negócio e conteúdo) e o
 * assistente (MCP).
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
  const [alreadyOnboarded] = useState(() => (ws.ownAccount !== null || ws.hasConnection) && !params.has('passo'))
  const own = useAccounts(ws.companyId, 'own')
  const networks = useNetworks(ws.companyId)
  // O LinkedIn conectado conta antes de o worker achar o perfil (a conta própria nasce depois).
  const hasNetwork = Boolean(own.data?.length) || Boolean(networks.data?.connections.some((c) => c.status === 'active'))
  const [noNetwork, setNoNetwork] = useState(false)
  const setStep = (n: number) => router.replace(`/onboarding?passo=${n}`)

  useEffect(() => {
    if (alreadyOnboarded) router.replace(APP_HOME)
    // F — o passo 1 cria a conta própria (OAuth ou @) sem sair dele: com `passo` na URL, o /v1/me
    // recarregado não manda a pessoa para a home no meio do onboarding.
    else if (!params.has('passo')) router.replace(`/onboarding?passo=${ONBOARDING_STEP.redes}`)
  }, [alreadyOnboarded, params, router])

  if (alreadyOnboarded) return null

  const finish = () => router.push(APP_HOME)

  if (step === LAST_STEP) {
    return (
      <OnboardingShell
        step={LAST_STEP}
        title="Seu assistente"
        subtitle="Conecte o autor.ai ao seu Claude ou ChatGPT. É lá que você vai criar ideias e roteiros."
        onBack={() => setStep(ONBOARDING_STEP.conteudo)}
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

  if (step === ONBOARDING_STEP.redes) {
    const next = () => {
      if (!hasNetwork) return setNoNetwork(true)
      setStep(ONBOARDING_STEP.inspiracao)
    }
    return (
      <OnboardingShell
        step={ONBOARDING_STEP.redes}
        title="Conecte suas redes"
        subtitle="Conecte o Instagram e o LinkedIn pela API oficial (ou acompanhe pelo @/link). Ao menos uma rede: seus posts viram a base para medir o que performa acima da sua média."
        primary={
          <Button onClick={next} loading={own.isPending}>
            Continuar
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <StepNetworks />
          {noNetwork && !hasNetwork && (
            <p role="alert" className="text-caption text-error">
              Conecte ou informe ao menos uma rede: Instagram ou LinkedIn
            </p>
          )}
        </div>
      </OnboardingShell>
    )
  }

  return (
    <OnboardingShell
      step={ONBOARDING_STEP.inspiracao}
      title="Seus perfis de inspiração"
      subtitle="Perfis do seu nicho que você quer acompanhar. Os posts deles entram na sua biblioteca, já marcados quando performam acima da média."
      onBack={() => setStep(ONBOARDING_STEP.redes)}
      onSkip={() => setStep(ONBOARDING_STEP.negocio)}
      primary={<Button onClick={() => setStep(ONBOARDING_STEP.negocio)}>Continuar</Button>}
    >
      <StepRivals />
    </OnboardingShell>
  )
}
