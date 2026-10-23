'use client'

import type { BusinessProfile } from '@repo/core/business-profile'
import { useState, type FormEvent, type ReactNode } from 'react'
import {
  BusinessDetails,
  BusinessEssentials,
  changedFields,
  ContentEssentials,
  countFilled,
  DETAIL_KEYS,
} from '@/components/business/BusinessSections'
import { Alert, Button, Skeleton, useToast } from '@/components/ui'
import { useBusinessProfile, useUpdateBusinessProfile } from '@/lib/queries/business-profile'
import { SettingsSection } from './SettingsSection'

const TITLE = 'Meu negócio'
const DESCRIPTION = 'O que seu assistente usa para escrever com a sua cara.'

/**
 * Configurações → Meu negócio: os dois blocos do onboarding e "Mais detalhes" (fechado). `publish_platforms` e
 * `tools` não aparecem (só pelo MCP); salva só o que mudou, então eles nunca vão no patch.
 */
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

function detailsTitle(n: number): string {
  if (n === 0) return 'Mais detalhes (opcional)'
  return `Mais detalhes · ${n} ${n === 1 ? 'preenchido' : 'preenchidos'}`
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
        <BusinessEssentials value={draft} onChange={onChange} />
      </Block>
      <Block title="Seu conteúdo">
        <ContentEssentials value={draft} onChange={onChange} />
      </Block>
      <details className="group flex flex-col gap-4 rounded-md border border-border p-4">
        <summary className="cursor-pointer rounded-xs text-sm font-medium tracking-wide text-text-tertiary uppercase outline-none focus-visible:outline-2 focus-visible:outline-ring">
          {detailsTitle(countFilled(draft, DETAIL_KEYS))}
        </summary>
        <div className="mt-4 flex flex-col gap-4">
          <p className="text-sm text-text-secondary">Seu assistente também preenche estes campos na conversa.</p>
          <BusinessDetails value={draft} onChange={onChange} />
        </div>
      </details>
      <div className="flex justify-end">
        <Button type="submit" disabled={!dirty} loading={update.isPending}>
          Salvar
        </Button>
      </div>
    </form>
  )
}
