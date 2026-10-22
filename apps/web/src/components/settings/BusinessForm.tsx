'use client'

import type { BusinessProfile } from '@repo/core/business-profile'
import { useState, type FormEvent, type ReactNode } from 'react'
import { AudienceStep, BusinessStep, changedFields, MomentStep, VoiceStep } from '@/components/business/BusinessSections'
import { Alert, Button, Skeleton, useToast } from '@/components/ui'
import { useBusinessProfile, useUpdateBusinessProfile } from '@/lib/queries/business-profile'
import { SettingsSection } from './SettingsSection'

const TITLE = 'Meu negócio'
const DESCRIPTION = 'O que seu assistente usa para escrever com a sua cara.'

/** Configurações → Meu negócio: os quatro blocos do perfil; salva só o que mudou (sem exigir obrigatórios). */
export function BusinessForm() {
  const profile = useBusinessProfile()
  return (
    <SettingsSection id="meu-negocio" title={TITLE} description={DESCRIPTION}>
      {profile.data ? (
        <Editor initial={profile.data} />
      ) : profile.isError ? (
        <Alert tone="error" title="Não foi possível carregar o perfil" description="Tente de novo em instantes." />
      ) : (
        <Skeleton className="h-64 w-full" />
      )}
    </SettingsSection>
  )
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-sm font-medium tracking-wide text-text-tertiary uppercase">{title}</h3>
      {children}
    </div>
  )
}

function Editor({ initial }: { initial: BusinessProfile }) {
  const { toast } = useToast()
  const update = useUpdateBusinessProfile()
  // `base` é o último estado salvo: o diff contra ele decide o que vai no patch.
  const [base, setBase] = useState(initial)
  const [draft, setDraft] = useState(initial)
  const [failed, setFailed] = useState(false)
  const patch = changedFields(base, draft)
  const dirty = Object.keys(patch).length > 0
  const onChange = (p: Partial<BusinessProfile>) => setDraft((d) => ({ ...d, ...p }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (update.isPending || !dirty) return
    setFailed(false)
    try {
      await update.mutateAsync(patch)
      setBase(draft)
      toast({ title: 'Perfil salvo' })
    } catch {
      setFailed(true)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-8">
      {failed && <Alert tone="error" title="Não foi possível salvar o perfil de negócio" description="Tente de novo em instantes." />}
      <Block title="Seu negócio">
        <BusinessStep value={draft} onChange={onChange} />
      </Block>
      <Block title="Seu público">
        <AudienceStep value={draft} onChange={onChange} />
      </Block>
      <Block title="Sua voz">
        <VoiceStep value={draft} onChange={onChange} />
      </Block>
      <Block title="Seu momento">
        <MomentStep value={draft} onChange={onChange} />
      </Block>
      <div className="flex justify-end">
        <Button type="submit" disabled={!dirty} loading={update.isPending}>
          Salvar
        </Button>
      </div>
    </form>
  )
}
