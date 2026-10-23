'use client'

import type { BusinessProfile } from '@repo/core/business-profile'
import { Check } from 'lucide-react'
import { useState, type ComponentType, type FormEvent } from 'react'
import {
  AudienceStep,
  BusinessStep,
  changedFields,
  MomentStep,
  requiredErrors,
  VoiceStep,
  type BusinessStepProps,
} from '@/components/business/BusinessSections'
import { Alert, Button, Skeleton } from '@/components/ui'
import { useBusinessProfile, useUpdateBusinessProfile } from '@/lib/queries/business-profile'
import { OnboardingShell } from './OnboardingShell'

export type BusinessStepNumber = 3 | 4 | 5 | 6

type StepConfig = {
  title: string
  subtitle: string
  Fields: ComponentType<BusinessStepProps>
  /** Obrigatórios do passo (3 e 4); os outros podem ser pulados. */
  required?: 'business' | 'audience'
}

const STEPS: Record<BusinessStepNumber, StepConfig> = {
  3: {
    title: 'Seu negócio',
    subtitle: 'Conte o que você faz. Seu assistente usa isso para escrever com a sua cara.',
    Fields: BusinessStep,
    required: 'business',
  },
  4: {
    title: 'Seu público',
    subtitle: 'Para quem você fala e o que essa pessoa vive.',
    Fields: AudienceStep,
    required: 'audience',
  },
  5: { title: 'Sua voz', subtitle: 'Como você quer soar e o que nunca pode aparecer.', Fields: VoiceStep },
  6: { title: 'Seu momento', subtitle: 'Em que fase você está agora.', Fields: MomentStep },
}

const formId = (step: BusinessStepNumber) => `onboarding-business-${step}`

export type StepBusinessProps = {
  step: BusinessStepNumber
  /** Depois de salvar (ou de pular, nos passos 5 e 6): o próximo passo, ou a home no 6. */
  onDone(): void
  onBack(): void
}

/**
 * Passos 3–6 do onboarding (perfil de negócio). O rascunho nasce do perfil salvo; "Continuar" valida
 * os obrigatórios (3 e 4) e manda `PATCH` só com o que mudou, então sair no meio não perde nada.
 */
export function StepBusiness({ step, onDone, onBack }: StepBusinessProps) {
  const profile = useBusinessProfile()
  const update = useUpdateBusinessProfile()
  const { title, subtitle } = STEPS[step]
  const last = step === 6
  const skippable = step === 5 || step === 6

  return (
    <OnboardingShell
      step={step}
      title={title}
      subtitle={subtitle}
      onBack={onBack}
      onSkip={skippable ? onDone : undefined}
      primary={
        <Button
          type="submit"
          form={formId(step)}
          icon={last ? Check : undefined}
          loading={update.isPending}
          disabled={!profile.data}
        >
          {last ? 'Concluir' : 'Continuar'}
        </Button>
      }
    >
      {profile.data ? (
        // A chave refaz o rascunho a cada passo, sempre a partir do perfil salvo.
        <StepForm key={step} step={step} initial={profile.data} onDone={onDone} save={update.mutateAsync} />
      ) : profile.isError ? (
        <Alert tone="error" title="Não foi possível carregar o perfil" description="Recarregue a página." />
      ) : (
        <Skeleton className="h-64 w-full" />
      )}
    </OnboardingShell>
  )
}

function StepForm({
  step,
  initial,
  onDone,
  save,
}: {
  step: BusinessStepNumber
  initial: BusinessProfile
  onDone(): void
  save: ReturnType<typeof useUpdateBusinessProfile>['mutateAsync']
}) {
  const { Fields, required } = STEPS[step]
  const [draft, setDraft] = useState(initial)
  const [errors, setErrors] = useState<BusinessStepProps['errors']>({})
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState(false)

  const onChange = (patch: Partial<BusinessProfile>) => {
    setDraft((d) => ({ ...d, ...patch }))
    // O erro de um campo some quando a pessoa mexe nele.
    setErrors((e) => {
      const next = { ...e }
      for (const key of Object.keys(patch)) delete next[key as keyof BusinessProfile]
      return next
    })
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setFailed(false)
    const missing = required ? requiredErrors(required, draft) : {}
    setErrors(missing)
    if (Object.keys(missing).length > 0) return

    const patch = changedFields(initial, draft)
    if (Object.keys(patch).length === 0) return onDone()
    setPending(true)
    try {
      await save(patch)
    } catch {
      setFailed(true)
      return
    } finally {
      setPending(false)
    }
    onDone()
  }

  return (
    <form id={formId(step)} onSubmit={submit} noValidate className="flex flex-col gap-6">
      {failed && <Alert tone="error" title="Não foi possível salvar. Tente de novo." />}
      <Fields value={draft} onChange={onChange} errors={errors} />
      {step === 5 && (
        <p className="text-sm text-text-secondary">
          Depois da primeira coleta, montamos um guia de voz a partir dos seus posts. Ele fica em Configurações.
        </p>
      )}
    </form>
  )
}
