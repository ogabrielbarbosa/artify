'use client'

import { Check, Ellipsis, Pencil, Plus, RefreshCw, Trash2, UserMinus, X } from 'lucide-react'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Metric,
  OriginBadge,
  PLATFORM_ICON,
  PlatformIcon,
} from '@/components/ui'
import { accountLabel, PLATFORM_LABEL, PLATFORMS, type Platform } from '@/lib/platform'
import {
  connectionErrorMessage,
  looseProfile,
  useAddAccount,
  useRemoveCreator,
  useUpdateCreator,
  type AccountListItem,
  type CreatorRow,
} from '@/lib/queries/connections'
import type { JobRow } from '@/lib/queries/jobs'
import { isActiveJob, postsText, rowJob, StatusCell } from './AccountRow'
import { ProfileHoverCard } from './ProfileHoverCard'

const ADD_FIELD: Record<Platform, { label: string; placeholder: string }> = {
  instagram: { label: '@ ou link do Instagram', placeholder: '@usuario' },
  linkedin: { label: 'Link do LinkedIn', placeholder: 'linkedin.com/in/nome' },
}

/** "As 2 contas e os 62 posts coletados serão apagados…" (a confirmação diz o que sai com a pessoa). */
export function removeCreatorDescription(accounts: AccountListItem[]): string {
  const n = accounts.length
  const posts = accounts.reduce((sum, a) => sum + a.postCount, 0)
  const contas = n === 1 ? 'A 1 conta' : `As ${n} contas`
  const coletados = posts === 1 ? 'o 1 post coletado' : `os ${posts} posts coletados`
  return `${contas} e ${coletados} serão apagados, junto com as análises e métricas. Cards da pipeline que usam esses posts como fonte perdem o link. Não é possível desfazer.`
}

export type CreatorCardProps = {
  creator: CreatorRow
  accounts: AccountListItem[]
  activeJobs: JobRow[]
  /** Sincronizar e remover uma conta ficam com a seção (erro e confirmação com o @ digitado). */
  onSyncAccount: (a: AccountListItem) => void
  onRemoveAccount: (a: AccountListItem) => void
}

/** Uma pessoa (rival): nome editável, uma linha por rede ligada, "+ rede" para a que falta e remover a pessoa. */
export function CreatorCard({ creator, accounts, activeJobs, onSyncAccount, onRemoveAccount }: CreatorCardProps) {
  const update = useUpdateCreator()
  const removeCreator = useRemoveCreator()
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(creator.display_name)
  const [nameError, setNameError] = useState<string | null>(null)
  const [adding, setAdding] = useState<Platform | null>(null)
  const [removing, setRemoving] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)

  const missing = PLATFORMS.filter((p) => !accounts.some((a) => a.platform === p))

  async function saveName(e: FormEvent) {
    e.preventDefault()
    const next = name.trim()
    if (!next) {
      setNameError('Informe um nome')
      return
    }
    if (next === creator.display_name) {
      setRenaming(false)
      return
    }
    try {
      await update.mutateAsync({ id: creator.id, displayName: next })
      setRenaming(false)
    } catch (err) {
      setNameError(connectionErrorMessage(err))
    }
  }

  async function confirmRemove() {
    try {
      await removeCreator.mutateAsync({ id: creator.id })
      setRemoving(false)
    } catch (err) {
      setRemoveError(connectionErrorMessage(err))
    }
  }

  return (
    <article aria-label={creator.display_name} className="flex flex-col rounded-md border border-border bg-surface">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-3">
        {renaming ? (
          <form onSubmit={saveName} noValidate className="flex min-w-0 flex-1 items-start gap-2">
            <Input
              label="Nome da pessoa"
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setNameError(null)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setRenaming(false)
                  setName(creator.display_name)
                }
              }}
              error={nameError}
              wrapperClassName="min-w-0 flex-1"
              autoComplete="off"
            />
            <Button type="submit" size="icon-sm" icon={Check} aria-label="Salvar nome" loading={update.isPending} className="mt-6" />
          </form>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <h3 className="truncate text-body font-medium text-text-primary">{creator.display_name}</h3>
            <Button
              variant="ghost"
              size="icon-sm"
              icon={Pencil}
              aria-label={`Renomear ${creator.display_name}`}
              onClick={() => {
                setName(creator.display_name)
                setNameError(null)
                setRenaming(true)
              }}
            />
          </div>
        )}
        <div className="flex shrink-0 items-center gap-1">
          {missing.map((p) => (
            <Button key={p} variant="ghost" size="sm" onClick={() => setAdding(adding === p ? null : p)}>
              + {PLATFORM_LABEL[p]}
            </Button>
          ))}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon-sm" icon={Ellipsis} aria-label={`Ações de ${creator.display_name}`} />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-48">
              <DropdownMenuItem
                icon={UserMinus}
                destructive
                onSelect={() => {
                  setRemoveError(null)
                  setRemoving(true)
                }}
              >
                Remover pessoa
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {adding && (
        <AddNetworkForm
          key={adding}
          platform={adding}
          creator={creator}
          onClose={() => setAdding(null)}
        />
      )}

      <ul aria-label={`Contas de ${creator.display_name}`} className="flex flex-col divide-y divide-border">
        {accounts.map((a) => {
          const activeJob = activeJobs.find((j) => j.account_id === a.id)
          const job = rowJob(a, activeJob)
          const collecting = job !== null && isActiveJob(job.status)
          const label = accountLabel(a)
          return (
            <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <ProfileHoverCard account={a} avatarSize={32} className="flex-1 basis-full md:basis-0">
                <PlatformIcon platform={a.platform} className="size-3.5 shrink-0 text-text-tertiary" />
                <Link
                  href={`/biblioteca?aba=rivais&conta=${encodeURIComponent(a.id)}`}
                  className="truncate rounded-xs text-body font-medium text-text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {label}
                </Link>
                <OriginBadge origin={a.origin} originDetail={a.origin_detail} />
              </ProfileHoverCard>
              <div className="flex w-36 shrink-0 flex-col gap-0.5 text-caption text-text-secondary">
                <span>
                  <Metric value={a.followers} metric="views" nullHint="Aguardando a primeira coleta" className="font-medium text-text-primary" />{' '}
                  seguidores
                </span>
                <span className="text-text-tertiary">{postsText(a.postCount)}</span>
              </div>
              <StatusCell account={a} job={job} />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon-sm" icon={Ellipsis} aria-label={`Ações de ${label}`} />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-48">
                  <DropdownMenuItem icon={RefreshCw} disabled={collecting} onSelect={() => onSyncAccount(a)}>
                    Sincronizar agora
                  </DropdownMenuItem>
                  <DropdownMenuItem icon={Trash2} destructive onSelect={() => onRemoveAccount(a)}>
                    Remover conta
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          )
        })}
      </ul>

      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={`Remover ${creator.display_name}?`}
        description={
          <>
            {removeCreatorDescription(accounts)}
            {removeError && (
              <span role="alert" className="mt-2 block text-error">
                {removeError}
              </span>
            )}
          </>
        }
        confirmLabel="Remover pessoa"
        confirmIcon={UserMinus}
        destructive
        loading={removeCreator.isPending}
        onConfirm={() => void confirmRemove()}
      />
    </article>
  )
}

/** "+ LinkedIn"/"+ Instagram": liga a rede que falta à mesma pessoa (`addAccount` com `creatorId`). */
function AddNetworkForm({
  platform,
  creator,
  onClose,
}: {
  platform: Platform
  creator: CreatorRow
  onClose: () => void
}) {
  const add = useAddAccount()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const field = ADD_FIELD[platform]

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (add.isPending || !value.trim()) return
    if (looseProfile(value).platform !== platform) {
      setError(platform === 'linkedin' ? 'Informe um link do LinkedIn (linkedin.com/in/…)' : 'Informe um @ ou link do Instagram')
      return
    }
    try {
      await add.mutateAsync({ input: value, kind: creator.kind, creatorId: creator.id })
      onClose()
    } catch (err) {
      setError(connectionErrorMessage(err))
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex items-start gap-2 border-b border-border px-4 py-3">
      <Input
        label={field.label}
        icon={PLATFORM_ICON[platform]}
        value={value}
        onChange={(e) => {
          setValue(e.target.value)
          setError(null)
        }}
        placeholder={field.placeholder}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        error={error}
        wrapperClassName="min-w-0 flex-1"
      />
      <div className="mt-6 flex gap-1">
        <Button type="submit" size="sm" icon={Plus} loading={add.isPending} className="h-10">
          Adicionar
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" icon={X} aria-label="Cancelar" onClick={onClose} className="h-10" />
      </div>
    </form>
  )
}
