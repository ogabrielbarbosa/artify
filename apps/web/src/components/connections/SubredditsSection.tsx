'use client'

import { MessageSquareText, RefreshCw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button, ConfirmDialog, EmptyState, OriginBadge, Skeleton, Switch } from '@/components/ui'
import { formatCompact } from '@/lib/format'
import {
  connectionErrorMessage,
  useAddSubreddit,
  useRemoveSubreddit,
  useSetSubredditActive,
  useSubreddits,
  useSyncReddit,
  type SubredditListItem,
} from '@/lib/queries/connections'
import type { JobRow } from '@/lib/queries/jobs'
import { useWorkspace } from '@/lib/workspace'
import { ListCard, PillAddForm, SectionHeader } from './Section'

/** "1.284 posts coletados". */
function collected(n: number): string {
  return `${formatCompact(n)} ${n === 1 ? 'post coletado' : 'posts coletados'}`
}

function removeDescription(s: SubredditListItem): string {
  const posts =
    s.postCount === 1
      ? `O post coletado de r/${s.name} será apagado`
      : `Os ${formatCompact(s.postCount)} posts coletados de r/${s.name} serão apagados`
  return `${posts} e a comunidade deixa de ser monitorada. Não é possível desfazer.`
}

/** Subreddits (mapa §6.4): adicionar, ativar/pausar, remover e Atualizar Reddit agora. */
export function SubredditsSection({ activeJobs }: { activeJobs: JobRow[] }) {
  const { companyId } = useWorkspace()
  const subs = useSubreddits(companyId)
  const add = useAddSubreddit()
  const remove = useRemoveSubreddit()
  const setActive = useSetSubredditActive()
  const sync = useSyncReddit()
  const [addError, setAddError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<SubredditListItem | null>(null)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const list = subs.data ?? []
  const redditRunning = activeJobs.some((j) => j.kind === 'sync_reddit')

  async function onAdd(name: string) {
    setAddError(null)
    try {
      await add.mutateAsync({ name })
      return true
    } catch (err) {
      setAddError(connectionErrorMessage(err))
      return false
    }
  }

  async function run(fn: () => Promise<unknown>) {
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(connectionErrorMessage(err))
    }
  }

  async function confirmRemove() {
    if (!removing) return
    setRemoveError(null)
    try {
      await remove.mutateAsync({ id: removing.id })
      setRemoving(null)
    } catch (err) {
      setRemoveError(connectionErrorMessage(err))
    }
  }

  return (
    <section aria-labelledby="conexoes-subreddits" className="flex flex-col gap-4">
      <SectionHeader
        id="conexoes-subreddits"
        title="Subreddits"
        description="Comunidades do Reddit monitoradas diariamente às 4h30"
        actions={
          <>
            <PillAddForm
              label="Nome do subreddit"
              placeholder="nome do subreddit"
              prefix="r/"
              pending={add.isPending}
              error={addError}
              onAdd={onAdd}
              onChange={() => setAddError(null)}
            />
            <Button
              variant="secondary"
              icon={RefreshCw}
              loading={sync.isPending || redditRunning}
              disabled={list.length === 0}
              onClick={() => void run(() => sync.mutateAsync())}
              className="md:self-start"
            >
              Atualizar Reddit agora
            </Button>
          </>
        }
      />
      {error && (
        <p role="alert" className="text-caption text-error">
          {error}
        </p>
      )}

      {subs.isPending ? (
        <Skeleton className="h-14 w-full rounded-md" />
      ) : subs.isError ? (
        <p role="alert" className="text-caption text-error">
          Não conseguimos carregar seus subreddits. Recarregue a página.
        </p>
      ) : list.length === 0 ? (
        <EmptyState
          icon={MessageSquareText}
          title="Nenhum subreddit ainda"
          description="Adicione comunidades onde seu público tira dúvidas: os tópicos mais quentes viram ideias de pauta."
          className="py-10"
        />
      ) : (
        <ListCard label="Subreddits">
          {list.map((s) => {
            const toggling = setActive.isPending && setActive.variables?.id === s.id
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <div className="flex min-w-0 flex-1 basis-full items-center gap-3 md:basis-0">
                  <span className="grid size-8 shrink-0 place-items-center rounded-sm bg-brand-orange-muted">
                    <MessageSquareText aria-hidden className="size-4 text-brand-orange" />
                  </span>
                  <span className="truncate text-body font-medium text-text-primary">r/{s.name}</span>
                  <OriginBadge origin={s.origin} originDetail={s.origin_detail} />
                </div>
                <span className="shrink-0 text-sm text-text-secondary md:w-42.5">{collected(s.postCount)}</span>
                <div className="ml-auto shrink-0 md:ml-0 md:w-27.5">
                  <Switch
                    checked={s.is_active}
                    disabled={toggling}
                    label={s.is_active ? 'Ativo' : 'Pausado'}
                    onCheckedChange={(checked) => void run(() => setActive.mutateAsync({ id: s.id, isActive: checked }))}
                  />
                </div>
                <Button
                  variant="outline"
                  size="icon-sm"
                  icon={Trash2}
                  aria-label={`Remover r/${s.name}`}
                  onClick={() => {
                    setRemoveError(null)
                    setRemoving(s)
                  }}
                />
              </li>
            )
          })}
        </ListCard>
      )}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remover r/${removing?.name ?? ''}?`}
        description={removing ? removeDescription(removing) : ''}
        confirmLabel="Remover"
        confirmIcon={Trash2}
        destructive
        loading={remove.isPending}
        onConfirm={() => void confirmRemove()}
      >
        {removeError && (
          <p role="alert" className="text-caption text-error">
            {removeError}
          </p>
        )}
      </ConfirmDialog>
    </section>
  )
}
