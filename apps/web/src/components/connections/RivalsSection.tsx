'use client'

import { AtSign, Ellipsis, RefreshCw, Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Input,
  Skeleton,
} from '@/components/ui'
import {
  connectionErrorMessage,
  looseHandle,
  useAccounts,
  useAddAccount,
  useRemoveAccount,
  useSyncAccount,
  type AccountListItem,
} from '@/lib/queries/connections'
import type { JobRow } from '@/lib/queries/jobs'
import { useWorkspace } from '@/lib/workspace'
import { AccountRow, isActiveJob, postsText, rowJob } from './AccountRow'
import { PillAddForm, SectionHeader } from './Section'

/** "Os 50 posts coletados de @x serão apagados" (o design pede o número real). */
function removeDescription(a: AccountListItem): string {
  const handle = `@${a.handle}`
  const posts =
    a.postCount === 1
      ? `O post coletado de ${handle} será apagado`
      : `Os ${a.postCount} posts coletados de ${handle} serão apagados`
  return `${posts}, junto com as análises e métricas. Cards da pipeline que usam esses posts como fonte perdem o link. Não é possível desfazer.`
}

/** Rivais (mapa §6.2): adicionar, sincronizar, remover (digitando o @) e abrir na Biblioteca. */
export function RivalsSection({ activeJobs }: { activeJobs: JobRow[] }) {
  const { companyId } = useWorkspace()
  const rivals = useAccounts(companyId, 'rival')
  const own = useAccounts(companyId, 'own')
  const add = useAddAccount()
  const sync = useSyncAccount()
  const remove = useRemoveAccount()
  const [addError, setAddError] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<AccountListItem | null>(null)
  const [confirmText, setConfirmText] = useState('')
  const [removeError, setRemoveError] = useState<string | null>(null)
  const list = rivals.data ?? []
  const ownHandle = own.data?.[0]?.handle

  async function onAdd(handle: string) {
    setAddError(null)
    if (ownHandle && looseHandle(handle) === ownHandle) {
      setAddError('Essa é a sua conta')
      return false
    }
    try {
      await add.mutateAsync({ handle, kind: 'rival' })
      return true
    } catch (err) {
      setAddError(connectionErrorMessage(err))
      return false
    }
  }

  async function onSync(a: AccountListItem) {
    setRowError(null)
    try {
      await sync.mutateAsync({ id: a.id })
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

  return (
    <section aria-labelledby="conexoes-rivais" className="flex flex-col gap-4">
      <SectionHeader
        id="conexoes-rivais"
        title="Rivais"
        description="Contas que você quer comparar e usar como fonte de ideias"
        actions={
          <PillAddForm
            label="@ do rival"
            placeholder="@ do rival"
            icon={AtSign}
            pending={add.isPending}
            error={addError}
            onAdd={onAdd}
            onChange={() => setAddError(null)}
          />
        }
      />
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
        <ul aria-label="Rivais" className="flex flex-col gap-2">
          {list.map((a) => {
            const activeJob = activeJobs.find((j) => j.account_id === a.id)
            const collecting = isActiveJob(rowJob(a, activeJob)?.status ?? 'succeeded')
            return (
              <AccountRow
                key={a.id}
                account={a}
                activeJob={activeJob}
                detail={[a.display_name, postsText(a.postCount)].filter(Boolean).join(' · ')}
                href={`/biblioteca?aba=rivais&conta=${encodeURIComponent(a.id)}`}
                actions={
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="icon-sm" icon={Ellipsis} aria-label={`Ações de @${a.handle}`} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent className="w-48">
                      <DropdownMenuItem icon={RefreshCw} disabled={collecting} onSelect={() => void onSync(a)}>
                        Sincronizar agora
                      </DropdownMenuItem>
                      <DropdownMenuItem icon={Trash2} destructive onSelect={() => askRemove(a)}>
                        Remover
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                }
              />
            )
          })}
        </ul>
      )}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remover @${removing?.handle ?? ''}?`}
        description={removing ? removeDescription(removing) : ''}
        confirmLabel="Remover rival"
        confirmIcon={Trash2}
        destructive
        loading={remove.isPending}
        confirmDisabled={!confirmMatches}
        onConfirm={() => void confirmRemove()}
      >
        <Input
          label={`Digite @${removing?.handle ?? ''} para confirmar`}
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
          placeholder={`Ex.: @${removing?.handle ?? ''}`}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          error={removeError}
        />
      </ConfirmDialog>
    </section>
  )
}
