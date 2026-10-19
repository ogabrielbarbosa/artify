'use client'

import { Swords, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button, ConfirmDialog, OriginBadge } from '@/components/ui'
import { connectionErrorMessage, useAddAccount, useRemoveAccount, type AccountListItem } from '@/lib/queries/connections'
import { accountLabel, profileInput } from '@/lib/platform'
import { postsText } from './AccountRow'
import { ProfileName, ProfileTrigger } from './ProfileTrigger'
import { ListCard } from './Section'

type Pending = { action: 'track' | 'remove'; account: AccountListItem }

/**
 * Perfis de inspiração só analisados (contas `reference`, de posts avulsos pelo link), dentro da
 * seção de perfis de inspiração: Acompanhar (`addAccount rival`) ou remover.
 */
export function AnalyzedOnlyList({ accounts }: { accounts: AccountListItem[] }) {
  const add = useAddAccount()
  const remove = useRemoveAccount()
  const [pending, setPending] = useState<Pending | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function confirm() {
    if (!pending) return
    setError(null)
    try {
      if (pending.action === 'track') await add.mutateAsync({ input: profileInput(pending.account), kind: 'rival' })
      else await remove.mutateAsync({ id: pending.account.id })
      setPending(null)
    } catch (err) {
      setError(connectionErrorMessage(err))
    }
  }

  const handle = pending ? accountLabel(pending.account) : ''
  const analyzed =
    pending?.account.postCount === 1
      ? `O post analisado de ${handle} será apagado`
      : `Os ${pending?.account.postCount ?? 0} posts analisados de ${handle} serão apagados`

  return (
    <div role="group" aria-labelledby="conexoes-so-analisados" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 id="conexoes-so-analisados" className="text-sm font-medium text-text-primary">
          Só posts analisados
        </h3>
        <p className="text-sm text-text-secondary">
          Contas de posts que você analisou pelo link. Não coletamos os outros posts nem acompanhamos os números.
        </p>
      </div>
      <ListCard label="Só posts analisados">
        {accounts.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
            <ProfileTrigger account={a} avatarSize={32} className="flex-1 basis-full md:basis-0">
              <ProfileName account={a} />
              <OriginBadge origin={a.origin} originDetail={a.origin_detail} />
            </ProfileTrigger>
            <span className="shrink-0 text-sm text-text-secondary md:w-40">{postsText(a.postCount, 'analisado')}</span>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                icon={Swords}
                aria-label={`Acompanhar ${accountLabel(a)}`}
                onClick={() => {
                  setError(null)
                  setPending({ action: 'track', account: a })
                }}
              >
                Acompanhar
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon={Trash2}
                aria-label={`Remover ${accountLabel(a)}`}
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

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending?.action === 'track' ? `Acompanhar ${handle}?` : `Remover ${handle}?`}
        description={
          pending?.action === 'track'
            ? `Vamos coletar os 50 posts mais recentes de ${handle} e acompanhar a conta todo dia. Os posts já analisados continuam na Biblioteca.`
            : `${analyzed}, junto com as análises e métricas. Não é possível desfazer.`
        }
        confirmLabel={pending?.action === 'track' ? 'Acompanhar' : 'Remover'}
        confirmIcon={pending?.action === 'track' ? Swords : Trash2}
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
    </div>
  )
}
