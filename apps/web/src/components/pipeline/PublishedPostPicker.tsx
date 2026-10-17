'use client'

import { ChevronDown, CirclePlus, Eye, Unlink } from 'lucide-react'
import { useState } from 'react'
import { FORMAT_ICONS, Metric, Popover, PopoverContent, PopoverTrigger, SearchInput } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatRelative } from '@/lib/format'
import type { PlatformName } from '@/lib/labels'
import { usePublishablePosts, type PublishablePost } from '@/lib/queries/pipeline'
import { useWorkspace } from '@/lib/workspace'

/** Primeira linha da legenda como título do post. */
export function postTitle(caption: string | null): string {
  const line = caption?.split('\n').find((l) => l.trim())?.trim()
  return line || 'Post sem legenda'
}

function Thumb({ url, className }: { url: string | null; className?: string }) {
  const [failed, setFailed] = useState(false)
  return url && !failed ? (
    // eslint-disable-next-line @next/next/no-img-element -- capa externa (CDN do Instagram), sem otimização do Next.
    <img
      src={url}
      alt=""
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn('shrink-0 rounded-xs object-cover', className)}
    />
  ) : (
    <span aria-hidden className={cn('shrink-0 rounded-xs bg-accent-surface', className)} />
  )
}

export type LinkedPost = { id: string; caption: string | null; views: number | null; thumbnail_url: string | null }

/**
 * "Post publicado" (mapa §5.2): posts da minha conta publicados depois da criação do card, mais
 * recentes primeiro. Ligar grava `published_post_id` (e o card vai para Publicado).
 */
export function PublishedPostPicker({
  cardId,
  platform,
  since,
  linked,
  open,
  onOpenChange,
  onSelect,
  onUnlink,
  disabled,
}: {
  cardId: string | null
  /** Rede do card: só entram posts dela. */
  platform: PlatformName
  /** `created_at` do card. */
  since: string
  linked: LinkedPost | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelect: (post: PublishablePost) => void
  onUnlink: () => void
  disabled?: boolean
}) {
  const { companyId, ownAccount } = useWorkspace()
  const [q, setQ] = useState('')
  const posts = usePublishablePosts(companyId, since, platform, open)
  const needle = q.trim().toLowerCase()
  const items = (posts.data ?? []).filter((p) => !needle || (p.caption ?? '').toLowerCase().includes(needle))

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            'inline-flex h-9 max-w-full min-w-0 cursor-pointer items-center gap-2 rounded-sm border border-border-strong px-3 text-body text-text-primary',
            'outline-none hover:bg-accent-surface focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
            open && 'border-ring',
          )}
        >
          {linked ? (
            <>
              <Thumb url={linked.thumbnail_url} className="h-6 w-5" />
              <span className="truncate">{postTitle(linked.caption)}</span>
              {platform !== 'linkedin' && (
                <span className="inline-flex shrink-0 items-center gap-1 text-caption text-text-secondary">
                  <Eye aria-hidden className="size-3" />
                  <Metric value={linked.views} metric="views" />
                </span>
              )}
            </>
          ) : (
            <>
              <CirclePlus aria-hidden className="size-4 shrink-0 text-text-secondary" />
              <span className="truncate">{open ? 'Selecionar post…' : 'Vincular post publicado'}</span>
            </>
          )}
          <ChevronDown aria-hidden className="size-3.5 shrink-0 text-text-secondary" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Selecionar post publicado"
        className="flex w-[min(460px,calc(100vw-32px))] flex-col gap-2 border-border-strong p-1.5"
      >
        <div className="flex items-center gap-2 px-1.5 pt-1.5">
          <SearchInput
            aria-label="Buscar nos seus posts"
            placeholder="Buscar nos seus posts…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="h-9 border-transparent bg-transparent px-1.5 focus-within:border-transparent focus-within:shadow-none"
          />
          {ownAccount && <span className="shrink-0 text-caption text-text-tertiary">@{ownAccount.handle}</span>}
        </div>
        <p className="px-2.5 pt-1 text-overline font-medium tracking-[0.8px] text-text-tertiary uppercase">
          Seus posts recentes
        </p>
        <ul role="listbox" aria-label="Seus posts recentes" className="flex max-h-80 flex-col gap-0.5 overflow-y-auto">
          {posts.isPending && <li className="px-2.5 py-3 text-sm text-text-tertiary">Carregando…</li>}
          {!posts.isPending && items.length === 0 && (
            <li className="px-2.5 py-3 text-sm text-text-tertiary">
              {needle ? 'Nenhum post com esse texto.' : 'Nenhum post seu publicado depois que este card foi criado.'}
            </li>
          )}
          {items.map((p) => {
            const Icon = FORMAT_ICONS[p.format]
            const elsewhere = p.linkedCardId !== null && p.linkedCardId !== cardId
            const selected = linked?.id === p.id
            return (
              <li
                key={p.id}
                role="option"
                aria-selected={selected}
                aria-disabled={elsewhere || undefined}
                tabIndex={elsewhere ? -1 : 0}
                onClick={() => !elsewhere && onSelect(p)}
                onKeyDown={(e) => {
                  if (!elsewhere && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    onSelect(p)
                  }
                }}
                className={cn(
                  'flex min-h-14 items-center gap-3 rounded-sm px-2.5 py-2 outline-none',
                  elsewhere
                    ? 'cursor-not-allowed opacity-50'
                    : 'cursor-pointer hover:bg-accent-surface focus-visible:bg-accent-surface',
                  selected && 'bg-accent-surface',
                )}
              >
                <Thumb url={p.thumbnail_url} className="h-10 w-8" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-body text-text-primary">{postTitle(p.caption)}</span>
                  <span className="flex min-w-0 items-center gap-1.5 text-caption text-text-tertiary">
                    <Icon aria-hidden className="size-3 shrink-0" />
                    {p.posted_at && <span className="whitespace-nowrap">{formatRelative(p.posted_at)}</span>}
                    {platform !== 'linkedin' && (
                      <>
                        <span aria-hidden>·</span>
                        <Eye aria-hidden className="size-3 shrink-0" />
                        <Metric value={p.views} metric="views" />
                      </>
                    )}
                    {elsewhere && <span className="truncate">· Vinculado a outro card</span>}
                  </span>
                </div>
              </li>
            )
          })}
        </ul>
        {linked && (
          <button
            type="button"
            onClick={onUnlink}
            className="flex h-9 cursor-pointer items-center gap-2 rounded-sm border-t border-border px-2.5 text-body text-text-secondary outline-none hover:bg-accent-surface hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Unlink aria-hidden className="size-3.5" />
            Desvincular post
          </button>
        )}
      </PopoverContent>
    </Popover>
  )
}
