'use client'

import type { BusinessProfile } from '@repo/core/business-profile'
import { useState, type ComponentType, type FormEvent } from 'react'
import {
  BusinessEssentials,
  changedFields,
  ContentEssentials,
  requiredErrors,
  type BusinessStepProps,
} from '@/components/business/BusinessSections'
import { Alert, Button, Skeleton } from '@/components/ui'
import { useBusinessProfile, useUpdateBusinessProfile } from '@/lib/queries/business-profile'
import { ONBOARDING_STEP, OnboardingShell } from './OnboardingShell'

export type BusinessStepNumber = typeof ONBOARDING_STEP.negocio | typeof ONBOARDING_STEP.conteudo

type StepConfig = {
  title: string
  subtitle: string
  Fields: ComponentType<BusinessStepProps>
  /** Passo com obrigatórios (Negócio); o de Conteúdo pode ser pulado. */
  required: boolean
}

const STEPS: Record<BusinessStepNumber, StepConfig> = {
  [ONBOARDING_STEP.negocio]: {
    title: 'Seu negócio',
    subtitle: 'O básico para seu assistente escrever com a sua cara.',
    Fields: BusinessEssentials,
    required: true,
  },
  [ONBOARDING_STEP.conteudo]: {
    title: 'Seu conteúdo',
    subtitle: 'Pode pular: seu assistente completa com você depois.',
    Fields: ContentEssentials,
    required: false,
  },
}

const formId = (step: BusinessStepNumber) => `onboarding-business-${step}`

export type StepBusinessProps = {
  step: BusinessStepNumber
  /** Depois de salvar (ou de pular, no passo de Conteúdo): o próximo passo. */
  onDone(): void
  onBack(): void
}

/**
 * Passos de negócio do onboarding (Negócio e Conteúdo). O rascunho nasce do perfil salvo; "Continuar" valida
 * os obrigatórios (Negócio) e manda `PATCH` só com o que mudou, então sair no meio não perde nada.
 */
export function StepBusiness({ step, onDone, onBack }: StepBusinessProps) {
  const profile = useBusinessProfile()
  const update = useUpdateBusinessProfile()
  const { title, subtitle } = STEPS[step]
  const skippable = !STEPS[step].required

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
          loading={update.isPending}
          disabled={!profile.data}
        >
          Continuar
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
    const missing = required ? requiredErrors(draft) : {}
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
      {step === ONBOARDING_STEP.conteudo && (
        <p className="text-sm text-text-secondary">
          Depois da primeira coleta, montamos um guia de voz a partir dos seus posts. Ele fica em Configurações.
        </p>
      )}
    </form>
  )
}
