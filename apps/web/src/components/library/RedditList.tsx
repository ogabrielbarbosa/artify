'use client'

import { ArrowBigUp, ArrowUpRight, Hash, MessageCircle, MessageSquareText, Plus, RefreshCw, SquareKanban } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { PeriodSelect } from '@/components/shell/PeriodSelect'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  EmptyState,
  FilterChip,
  Skeleton,
  useToast,
} from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatCompact, formatRelative } from '@/lib/format'
import type { LibraryState } from '@/lib/library-url'
import { useSubreddits, useSyncReddit, type SubredditListItem } from '@/lib/queries/connections'
import { useCreateCardFromSource, useRedditPosts, type RedditPostItem } from '@/lib/queries/posts'
import { usePlatformFilter } from '@/lib/platform'
import { useWorkspace } from '@/lib/workspace'

const EXCERPT_MAX = 280

function excerpt(body: string | null): string | null {
  const text = body?.replace(/\s+/g, ' ').trim()
  if (!text) return null
  return text.length > EXCERPT_MAX ? `${text.slice(0, EXCERPT_MAX).trimEnd()}…` : text
}

const commentsText = (n: number) => `${formatCompact(n)} ${n === 1 ? 'comentário' : 'comentários'}`

function SubredditFilter({
  subreddits,
  value,
  onChange,
}: {
  subreddits: SubredditListItem[]
  value?: string
  onChange: (id?: string) => void
}) {
  const current = subreddits.find((s) => s.id === value)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <FilterChip
          label="Subreddit"
          icon={Hash}
          active
          value={current ? `r/${current.name}` : `Todos · ${subreddits.length}`}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-60 overflow-y-auto">
        <DropdownMenuRadioGroup value={value ?? ''} onValueChange={(v) => onChange(v || undefined)}>
          <DropdownMenuRadioItem value="">Todos</DropdownMenuRadioItem>
          {subreddits.map((s) => (
            <DropdownMenuRadioItem key={s.id} value={s.id}>
              r/{s.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function MinScoreField({ value, onChange }: { value?: number; onChange: (v?: number) => void }) {
  const [draft, setDraft] = useState(value ? String(value) : '')
  const commit = () => {
    const n = Math.trunc(Number(draft))
    onChange(Number.isFinite(n) && n > 0 ? n : undefined)
  }
  return (
    <label className="inline-flex h-8 items-center gap-2 rounded-pill border border-border pr-1 pl-3 text-sm text-text-secondary">
      <ArrowBigUp aria-hidden className="size-3.5" />
      Score mínimo
      <input
        type="number"
        inputMode="numeric"
        min={0}
        value={draft}
        placeholder="0"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          }
        }}
        className="h-6 w-16 rounded-pill border border-input-border bg-input px-2 font-mono text-caption text-text-primary outline-none [appearance:textfield] focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-inner-spin-button]:appearance-none"
      />
    </label>
  )
}

function RedditItem({ post, creating, onCreate }: { post: RedditPostItem; creating: boolean; onCreate: () => void }) {
  const text = excerpt(post.body)
  return (
    <article aria-label={post.title} className="flex gap-4 border-b border-border p-5 last:border-b-0">
      <div className="flex w-12 shrink-0 flex-col items-center gap-0.5 pt-0.5 md:w-16">
        <ArrowBigUp aria-hidden className="size-4.5 text-brand-orange" />
        <span className="font-mono text-sm font-medium text-text-primary">
          {post.score === null ? '—' : formatCompact(post.score)}
        </span>
        <span className="text-micro text-text-tertiary">score</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-text-tertiary">
          <span className="rounded-xs bg-brand-orange-muted px-1.5 py-0.5 text-micro font-semibold text-brand-orange">
            r/{post.subreddit.name}
          </span>
          {post.posted_at && <span>{formatRelative(post.posted_at)}</span>}
        </div>
        <h3 className="text-[15px] leading-snug font-medium text-text-primary">{post.title}</h3>
        {text && <p className="text-sm leading-normal text-text-secondary">{text}</p>}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-caption text-text-secondary">
          {post.num_comments !== null && (
            <span className="inline-flex items-center gap-1.5">
              <MessageCircle aria-hidden className="size-3.5" />
              {commentsText(post.num_comments)}
            </span>
          )}
          {post.url && (
            <a
              href={post.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-xs outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
            >
              Abrir no Reddit
              <ArrowUpRight aria-hidden className="size-3.5" />
            </a>
          )}
          <Button variant="outline" size="sm" icon={SquareKanban} loading={creating} onClick={onCreate} className="ml-auto">
            Criar card
          </Button>
        </div>
      </div>
    </article>
  )
}

function SubredditsPanel({
  subreddits,
  value,
  onChange,
}: {
  subreddits: SubredditListItem[]
  value?: string
  onChange: (id?: string) => void
}) {
  return (
    <section aria-labelledby="reddit-monitorados" className="rounded-lg border border-border bg-surface p-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 id="reddit-monitorados" className="text-body font-medium text-text-primary">
          Subreddits monitorados
        </h2>
        <span className="text-caption text-text-tertiary">{subreddits.length}</span>
      </div>
      <ul className="flex flex-col">
        {subreddits.map((s) => {
          const active = value === s.id
          return (
            <li key={s.id}>
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onChange(active ? undefined : s.id)}
                className={cn(
                  'flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-sm px-2 text-left text-body outline-none hover:bg-accent-surface focus-visible:outline-2 focus-visible:outline-ring',
                  active ? 'bg-accent-surface text-text-primary' : 'text-text-secondary-fg',
                  !s.is_active && 'opacity-60',
                )}
              >
                <MessageSquareText aria-hidden className="size-4 shrink-0 text-brand-orange" />
                <span className="min-w-0 flex-1 truncate">r/{s.name}</span>
                <span className="shrink-0 text-caption text-text-tertiary">
                  {s.is_active ? `${formatCompact(s.postCount)} ${s.postCount === 1 ? 'post' : 'posts'}` : 'Pausado'}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <Link
        href="/conexoes"
        className="mt-1 inline-flex h-9 items-center gap-2 rounded-sm px-2 text-sm text-text-secondary outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Plus aria-hidden className="size-4" />
        Adicionar subreddit
      </Link>
    </section>
  )
}

/** Aba Reddit (mapa §4.3): filtros, posts por score e "Criar card" → editor na Pipeline. */
export function RedditList({ state, onChange }: { state: LibraryState; onChange: (patch: Partial<LibraryState>) => void }) {
  const { companyId } = useWorkspace()
  const router = useRouter()
  const { toast } = useToast()
  const subs = useSubreddits(companyId)
  const filters = { subredditId: state.subredditId, period: state.period, minScore: state.minScore }
  const posts = useRedditPosts(companyId, filters)
  const sync = useSyncReddit()
  const createFromSource = useCreateCardFromSource()
  // Reddit não tem rede: o card nasce na rede escolhida no seletor (Instagram em "Todas").
  const cardPlatform = usePlatformFilter() ?? 'instagram'
  const [creatingId, setCreatingId] = useState<string | null>(null)
  const subreddits = subs.data ?? []
  const items = posts.data?.pages.flatMap((p) => p.items) ?? []
  const total = posts.data?.pages[0]?.total ?? null
  const filtered = Boolean(state.subredditId || state.period || state.minScore)

  async function createCard(post: RedditPostItem) {
    setCreatingId(post.id)
    try {
      const card = await createFromSource.mutateAsync({ sourceRedditPostId: post.id, title: post.title,
        format: cardPlatform === 'linkedin' ? 'text' : 'reel',
        platform: cardPlatform,
      })
      router.push(`/pipeline?card=${encodeURIComponent(card.id)}`)
    } catch {
      toast({ title: 'Não deu para criar o card', description: 'Tente de novo em instantes.', tone: 'error' })
      setCreatingId(null)
    }
  }

  async function syncNow() {
    try {
      await sync.mutateAsync()
      toast({ title: 'Coleta do Reddit iniciada', tone: 'success' })
    } catch {
      toast({ title: 'Não deu para atualizar agora', description: 'Tente de novo em instantes.', tone: 'error' })
    }
  }

  if (subs.isPending) return <Skeleton className="h-64 w-full rounded-lg" />
  if (subs.isError) {
    return (
      <p role="alert" className="text-caption text-error">
        Não conseguimos carregar o Reddit. Recarregue a página.
      </p>
    )
  }
  if (subreddits.length === 0) {
    return (
      <EmptyState
        icon={MessageSquareText}
        title="Adicione subreddits em Conexões"
        description="Comunidades onde seu público tira dúvidas e reclama. Os tópicos mais quentes viram ideias de pauta."
        action={
          <Button asChild>
            <Link href="/conexoes">
              <Plus aria-hidden />
              Ir para Conexões
            </Link>
          </Button>
        }
      />
    )
  }

  let body
  if (posts.isPending) body = <Skeleton className="h-64 w-full rounded-lg" />
  else if (posts.isError) {
    body = (
      <p role="alert" className="text-caption text-error">
        Não conseguimos carregar os posts do Reddit. Recarregue a página.
      </p>
    )
  } else if (items.length === 0 && !filtered) {
    body = (
      <EmptyState
        title="Nenhum post coletado ainda"
        description="A primeira coleta roda às 4h30, ou clique em Atualizar agora."
        action={
          <Button variant="primary" icon={RefreshCw} loading={sync.isPending} onClick={() => void syncNow()}>
            Atualizar agora
          </Button>
        }
      />
    )
  } else if (items.length === 0) {
    body = (
      <EmptyState
        title="Nenhum post com esses filtros"
        action={
          <Button variant="outline" onClick={() => onChange({ subredditId: undefined, period: undefined, minScore: undefined })}>
            Limpar filtros
          </Button>
        }
      />
    )
  } else {
    body = (
      <div className="flex flex-col gap-4">
        <div className="overflow-hidden rounded-lg border border-border bg-surface">
          {items.map((p) => (
            <RedditItem key={p.id} post={p} creating={creatingId === p.id} onCreate={() => void createCard(p)} />
          ))}
        </div>
        {posts.hasNextPage && (
          <Button
            variant="outline"
            className="self-center"
            loading={posts.isFetchingNextPage}
            onClick={() => void posts.fetchNextPage()}
          >
            Carregar mais
          </Button>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <SubredditFilter subreddits={subreddits} value={state.subredditId} onChange={(subredditId) => onChange({ subredditId })} />
        <PeriodSelect allowAll value={state.period ?? null} onChange={(p) => onChange({ period: p ?? undefined })} />
        <MinScoreField key={state.minScore ?? 0} value={state.minScore} onChange={(minScore) => onChange({ minScore })} />
        {total !== null && (
          <span className="ml-auto text-sm text-text-tertiary">
            {formatCompact(total)} {total === 1 ? 'post' : 'posts'} · ordenado por score
          </span>
        )}
      </div>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">{body}</div>
        <aside className="w-full shrink-0 lg:w-85">
          <SubredditsPanel subreddits={subreddits} value={state.subredditId} onChange={(subredditId) => onChange({ subredditId })} />
        </aside>
      </div>
    </div>
  )
}
