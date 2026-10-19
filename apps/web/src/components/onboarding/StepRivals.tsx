'use client'

import { AtSign, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Avatar } from '@/components/ui'
import { avatarUrl } from '@/lib/avatar'
import { formatCompact } from '@/lib/format'
import { LABELS } from '@/lib/labels'
import { accountLabel } from '@/lib/platform'
import {
  connectionErrorMessage,
  sameProfile,
  useAccounts,
  useAddAccount,
  useRemoveAccount,
  type AccountListItem,
} from '@/lib/queries/connections'
import { useWorkspace } from '@/lib/workspace'
import { AddedList, AddedRow, AddForm } from './OnboardingShell'

/** "Dr. Paulo · 48,2 mil seguidores"; antes da primeira coleta, o estado da coleta. */
function rivalDetail(a: AccountListItem): string {
  const parts: string[] = []
  if (a.display_name) parts.push(a.display_name)
  if (a.status === 'not_found') parts.push(LABELS.accountStatus.not_found)
  else if (a.followers !== null) parts.push(`${formatCompact(a.followers)} seguidores`)
  else if (a.job && (a.job.status === 'queued' || a.job.status === 'running')) parts.push('Coletando o perfil…')
  else parts.push('Aguardando a primeira coleta')
  return parts.join(' · ')
}

/** Passo 2: adicionar (`addAccount rival`) e remover rivais, com a dica do ChatGPT. */
export function StepRivals() {
  const { companyId } = useWorkspace()
  const rivals = useAccounts(companyId, 'rival')
  const own = useAccounts(companyId, 'own')
  const add = useAddAccount()
  const remove = useRemoveAccount()
  const [error, setError] = useState<string | null>(null)
  const list = rivals.data ?? []

  async function onAdd(handle: string) {
    setError(null)
    if (own.data?.some((a) => sameProfile(handle, a))) {
      setError('Essa é a sua conta')
      return false
    }
    try {
      await add.mutateAsync({ input: handle, kind: 'rival' })
      return true
    } catch (err) {
      setError(connectionErrorMessage(err))
      return false
    }
  }

  async function onRemove(id: string) {
    try {
      await remove.mutateAsync({ id })
    } catch (err) {
      setError(connectionErrorMessage(err))
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <AddForm
        label="Adicionar perfil de inspiração"
        icon={AtSign}
        placeholder="@ ou link do perfil"
        helper="Aceita @usuario, link do Instagram ou link do LinkedIn (linkedin.com/in/…)."
        pending={add.isPending}
        error={error}
        onAdd={onAdd}
        onChange={() => setError(null)}
      />

      {rivals.isError && (
        <p role="alert" className="text-caption text-error">
          Não conseguimos carregar seus perfis de inspiração. Recarregue a página.
        </p>
      )}

      {list.length > 0 && (
        <AddedList
          title={list.length === 1 ? '1 perfil adicionado' : `${list.length} perfis adicionados`}
          label="Perfis adicionados"
        >
          {list.map((a) => (
            <AddedRow
              key={a.id}
              leading={<Avatar name={a.display_name ?? a.handle} src={avatarUrl(a.avatar_path)} size={40} className="size-9" />}
              title={accountLabel(a)}
              detail={rivalDetail(a)}
              removeLabel={`Remover ${accountLabel(a)}`}
              removing={remove.isPending && remove.variables?.id === a.id}
              onRemove={() => void onRemove(a.id)}
            />
          ))}
        </AddedList>
      )}

      <div className="flex items-start gap-3 rounded-md border border-brand-border bg-brand-muted/40 p-4">
        <Sparkles aria-hidden className="mt-px size-4.5 shrink-0 text-brand" />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-body font-medium text-text-primary">
            Dica: depois você pode pedir ao seu ChatGPT para descobrir perfis de inspiração
          </p>
          <p className="text-sm text-text-secondary">
            Ex.: “Encontre 5 perfis de dentistas que viralizam e adicione como perfis de inspiração.”
          </p>
        </div>
      </div>
    </div>
  )
}
