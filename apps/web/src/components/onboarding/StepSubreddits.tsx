'use client'

import { Plus } from 'lucide-react'
import { useState } from 'react'
import { focusRing } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatCompact } from '@/lib/format'
import {
  connectionErrorMessage,
  useAddSubreddit,
  useRemoveSubreddit,
  useSubreddits,
  type SubredditListItem,
} from '@/lib/queries/connections'
import { useWorkspace } from '@/lib/workspace'
import { AddedList, AddedRow, AddForm } from './OnboardingShell'

/** Exemplos clicáveis do design (onboarding-3-subreddits). */
export const SUBREDDIT_SUGGESTIONS = [
  'marketing',
  'socialmedia',
  'Entrepreneur',
  'Instagram',
  'content_marketing',
  'copywriting',
  'DigitalMarketing',
]

function subredditDetail(s: SubredditListItem): string {
  if (s.postCount === 0) return 'Nenhum post coletado ainda'
  return s.postCount === 1 ? '1 post coletado' : `${formatCompact(s.postCount)} posts coletados`
}

/** Passo 3: adicionar (`addSubreddit`, também pelos exemplos) e remover subreddits. */
export function StepSubreddits() {
  const { companyId } = useWorkspace()
  const subreddits = useSubreddits(companyId)
  const add = useAddSubreddit()
  const remove = useRemoveSubreddit()
  const [error, setError] = useState<string | null>(null)
  const list = subreddits.data ?? []
  const followed = new Set(list.map((s) => s.name.toLowerCase()))
  const suggestions = SUBREDDIT_SUGGESTIONS.filter((name) => !followed.has(name.toLowerCase()))

  async function onAdd(name: string) {
    setError(null)
    try {
      await add.mutateAsync({ name })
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
        label="Adicionar subreddit"
        prefix="r/"
        placeholder="nome da comunidade"
        helper="Aceita r/nome, nome ou link do subreddit."
        pending={add.isPending}
        error={error}
        onAdd={onAdd}
        onChange={() => setError(null)}
      />

      {subreddits.isError && (
        <p role="alert" className="text-caption text-error">
          Não conseguimos carregar seus subreddits. Recarregue a página.
        </p>
      )}

      {list.length > 0 && (
        <AddedList
          title={list.length === 1 ? '1 subreddit adicionado' : `${list.length} subreddits adicionados`}
          label="Subreddits adicionados"
        >
          {list.map((s) => (
            <AddedRow
              key={s.id}
              leading={
                <span
                  aria-hidden
                  className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-orange-muted font-mono text-caption text-brand-orange"
                >
                  r/
                </span>
              }
              title={`r/${s.name}`}
              detail={subredditDetail(s)}
              removeLabel={`Remover r/${s.name}`}
              removing={remove.isPending && remove.variables?.id === s.id}
              onRemove={() => void onRemove(s.id)}
            />
          ))}
        </AddedList>
      )}

      {suggestions.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm text-text-secondary">Sugestões para começar</h2>
          <ul className="flex flex-wrap gap-2">
            {suggestions.map((name) => (
              <li key={name}>
                <button
                  type="button"
                  aria-label={`Adicionar r/${name}`}
                  disabled={add.isPending}
                  onClick={() => void onAdd(name)}
                  className={cn(
                    'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-pill border border-border-strong px-3 text-sm text-text-primary',
                    'transition-colors hover:bg-accent-surface disabled:pointer-events-none disabled:opacity-50',
                    focusRing,
                  )}
                >
                  <Plus aria-hidden className="size-3.5 text-text-secondary" />
                  r/{name}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
