'use client'

import { Check } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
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
      <OnboardingFlow />
    </AppProviders>
  )
}

function OnboardingFlow() {
  const ws = useWorkspace()
  const router = useRouter()
  // Decide na entrada: a conta própria criada no passo 1 não tira a pessoa do onboarding.
  const [alreadyOnboarded] = useState(() => ws.ownAccount !== null)
  const [step, setStep] = useState(1)
  const [own, setOwn] = useState<OwnAccountRef | null>(null)
  const [savingOwn, setSavingOwn] = useState(false)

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
          current={own}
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
