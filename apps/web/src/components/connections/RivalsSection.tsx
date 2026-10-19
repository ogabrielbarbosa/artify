'use client'

import { Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import { ConfirmDialog, EmptyState, Input, Skeleton } from '@/components/ui'
import { accountLabel } from '@/lib/platform'
import {
  connectionErrorMessage,
  looseHandle,
  useCreators,
  useIngestAccount,
  useRemoveAccount,
  useSyncAccount,
  type AccountListItem,
} from '@/lib/queries/connections'
import type { JobRow } from '@/lib/queries/jobs'
import { useWorkspace } from '@/lib/workspace'
import { AddCreatorForm } from './AddCreatorForm'
import { CreatorCard } from './CreatorCard'
import { SectionHeader } from './Section'

/** "Os 50 posts coletados de @x serão apagados" (o design pede o número real). */
function removeDescription(a: AccountListItem): string {
  const handle = accountLabel(a)
  const posts =
    a.postCount === 1
      ? `O post coletado de ${handle} será apagado`
      : `Os ${a.postCount} posts coletados de ${handle} serão apagados`
  return `${posts}, junto com as análises e métricas. Cards da pipeline que usam esses posts como fonte perdem o link. Não é possível desfazer.`
}

/** Rivais (mapa §6.2, spec §6.3): um cartão por pessoa com as redes ligadas; adicionar, sincronizar, remover conta (digitando o @) ou a pessoa toda. */
export function RivalsSection({ activeJobs }: { activeJobs: JobRow[] }) {
  const { companyId } = useWorkspace()
  const rivals = useCreators(companyId, 'rival')
  const sync = useSyncAccount()
  const ingest = useIngestAccount()
  const remove = useRemoveAccount()
  const [rowError, setRowError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<AccountListItem | null>(null)
  const [confirmText, setConfirmText] = useState('')
  const [removeError, setRemoveError] = useState<string | null>(null)
  const list = rivals.data ?? []

  async function onSync(a: AccountListItem) {
    setRowError(null)
    try {
      await sync.mutateAsync({ id: a.id })
    } catch (err) {
      setRowError(connectionErrorMessage(err))
    }
  }

  async function onIngest(a: AccountListItem) {
    setRowError(null)
    try {
      await ingest.mutateAsync({ id: a.id })
    } catch (err) {
      setRowError(connectionErrorMessage(err))
    }
  }

  function askRemove(a: AccountListItem) {
    setConfirmText('')
    setRemoveError(null)
    setRemoving(a)
  }

  async function confirmRemove() {
    if (!removing) return
    try {
      await remove.mutateAsync({ id: removing.id })
      setRemoving(null)
    } catch (err) {
      setRemoveError(connectionErrorMessage(err))
    }
  }

  const confirmMatches = removing !== null && looseHandle(confirmText) === removing.handle
  const removingLabel = removing ? accountLabel(removing) : ''

  return (
    <section aria-labelledby="conexoes-rivais" className="flex flex-col gap-4">
      <SectionHeader
        id="conexoes-rivais"
        title="Rivais"
        description="Pessoas que você quer comparar e usar como fonte de ideias, no Instagram e no LinkedIn"
      />
      <AddCreatorForm />
      {rowError && (
        <p role="alert" className="text-caption text-error">
          {rowError}
        </p>
      )}

      {rivals.isPending ? (
        <Skeleton className="h-17.5 w-full rounded-md" />
      ) : rivals.isError ? (
        <p role="alert" className="text-caption text-error">
          Não conseguimos carregar seus rivais. Recarregue a página.
        </p>
      ) : list.length === 0 ? (
        <EmptyState icon={Users} title="Adicione rivais para comparar e achar ideias" className="py-10" />
      ) : (
        <div className="flex flex-col gap-3">
          {list.map(({ creator, accounts }) => (
            <CreatorCard
              key={creator.id}
              creator={creator}
              accounts={accounts}
              activeJobs={activeJobs}
              onSyncAccount={(a) => void onSync(a)}
              onIngestAccount={(a) => void onIngest(a)}
              onRemoveAccount={askRemove}
            />
          ))}
        </div>
      )}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remover ${removingLabel}?`}
        description={removing ? removeDescription(removing) : ''}
        confirmLabel="Remover conta"
        confirmIcon={Trash2}
        destructive
        loading={remove.isPending}
        confirmDisabled={!confirmMatches}
        onConfirm={() => void confirmRemove()}
      >
        <Input
          label={`Digite ${removingLabel} para confirmar`}
          value={confirmText}
          onChange={(e) => {
            setConfirmText(e.target.value)
            setRemoveError(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && confirmMatches) {
              e.preventDefault()
              void confirmRemove()
            }
          }}
          placeholder={`Ex.: ${removingLabel}`}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          error={removeError}
        />
      </ConfirmDialog>
    </section>
  )
}
