'use client'

import { Swords, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Avatar, Button, ConfirmDialog, OriginBadge, Skeleton } from '@/components/ui'
import { avatarUrl } from '@/lib/avatar'
import {
  connectionErrorMessage,
  useAccounts,
  useAddAccount,
  useRemoveAccount,
  type AccountListItem,
} from '@/lib/queries/connections'
import { useWorkspace } from '@/lib/workspace'
import { postsText } from './AccountRow'
import { ListCard, SectionHeader } from './Section'

type Pending = { action: 'promote' | 'remove'; account: AccountListItem }

/** Referências (mapa §6.3): contas de posts avulsos; Promover a rival (`addAccount rival`) ou remover. */
export function ReferencesSection() {
  const { companyId } = useWorkspace()
  const refs = useAccounts(companyId, 'reference')
  const add = useAddAccount()
  const remove = useRemoveAccount()
  const [pending, setPending] = useState<Pending | null>(null)
  const [error, setError] = useState<string | null>(null)
  const list = refs.data ?? []

  async function confirm() {
    if (!pending) return
    setError(null)
    try {
      if (pending.action === 'promote') await add.mutateAsync({ handle: pending.account.handle, kind: 'rival' })
      else await remove.mutateAsync({ id: pending.account.id })
      setPending(null)
    } catch (err) {
      setError(connectionErrorMessage(err))
    }
  }

  const handle = pending ? `@${pending.account.handle}` : ''
  const analyzed =
    pending?.account.postCount === 1
      ? `O post analisado de ${handle} será apagado`
      : `Os ${pending?.account.postCount ?? 0} posts analisados de ${handle} serão apagados`

  return (
    <section aria-labelledby="conexoes-referencias" className="flex flex-col gap-4">
      <SectionHeader
        id="conexoes-referencias"
        title="Referências"
        description="Contas de onde você analisou posts avulsos pelo link"
      />

      {refs.isPending ? (
        <Skeleton className="h-14 w-full rounded-md" />
      ) : refs.isError ? (
        <p role="alert" className="text-caption text-error">
          Não conseguimos carregar suas referências. Recarregue a página.
        </p>
      ) : list.length === 0 ? (
        <p className="rounded-md border border-border bg-surface px-4 py-4 text-sm text-text-secondary">
          Quando você analisar um post pelo link, a conta de quem publicou aparece aqui.
        </p>
      ) : (
        <ListCard label="Referências">
          {list.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div className="flex min-w-0 flex-1 basis-full items-center gap-3 md:basis-0">
                <Avatar name={a.display_name ?? a.handle} src={avatarUrl(a.avatar_path)} size={32} />
                <span className="truncate text-body font-medium text-text-primary">@{a.handle}</span>
                <OriginBadge origin={a.origin} originDetail={a.origin_detail} />
              </div>
              <span className="shrink-0 text-sm text-text-secondary md:w-40">{postsText(a.postCount, 'analisado')}</span>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  icon={Swords}
                  aria-label={`Promover @${a.handle} a rival`}
                  onClick={() => {
                    setError(null)
                    setPending({ action: 'promote', account: a })
                  }}
                >
                  Promover a rival
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={Trash2}
                  aria-label={`Remover @${a.handle}`}
                  onClick={() => {
                    setError(null)
                    setPending({ action: 'remove', account: a })
                  }}
                >
                  Remover
                </Button>
              </div>
            </li>
          ))}
        </ListCard>
      )}

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending?.action === 'promote' ? `Promover ${handle} a rival?` : `Remover ${handle}?`}
        description={
          pending?.action === 'promote'
            ? `Vamos coletar os 50 posts mais recentes de ${handle} e acompanhar a conta todo dia, como os outros rivais. Os posts já analisados continuam na Biblioteca.`
            : `${analyzed}, junto com as análises e métricas. Não é possível desfazer.`
        }
        confirmLabel={pending?.action === 'promote' ? 'Promover a rival' : 'Remover'}
        confirmIcon={pending?.action === 'promote' ? Swords : Trash2}
        destructive={pending?.action === 'remove'}
        loading={add.isPending || remove.isPending}
        onConfirm={() => void confirm()}
      >
        {error && (
          <p role="alert" className="text-caption text-error">
            {error}
          </p>
        )}
      </ConfirmDialog>
    </section>
  )
}
