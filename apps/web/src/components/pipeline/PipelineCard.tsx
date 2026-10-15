'use client'

import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Eye } from 'lucide-react'
import { useId, type KeyboardEvent } from 'react'
import { FORMAT_ICONS, Metric, OriginBadge, SourceBadge } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatRelative } from '@/lib/format'
import type { PipelineCardItem } from '@/lib/queries/pipeline'

/** "criado há 2 h" (nunca editado) · "atualizado há 20 min" · "publicado há 2 d" (com post ligado). */
export function cardDateText(card: PipelineCardItem): string {
  if (card.status === 'published' && card.publishedPost?.posted_at) {
    return `publicado ${formatRelative(card.publishedPost.posted_at)}`
  }
  const edited = Date.parse(card.updated_at) - Date.parse(card.created_at) >= 60_000
  return edited ? `atualizado ${formatRelative(card.updated_at)}` : `criado ${formatRelative(card.created_at)}`
}

/** Conteúdo visual do card (também usado no card que flutua durante o arraste). */
export function PipelineCardBody({ card, titleId }: { card: PipelineCardItem; titleId?: string }) {
  const Icon = FORMAT_ICONS[card.format]
  return (
    <>
      <div className="flex w-full items-start gap-2">
        <span className="grid size-6.5 shrink-0 place-items-center rounded-xs bg-accent-surface">
          <Icon aria-hidden className="size-3.25 text-text-primary" />
        </span>
        <h3 id={titleId} className="line-clamp-3 min-w-0 flex-1 pt-0.5 text-body font-medium text-text-primary">
          {card.title}
        </h3>
      </div>
      {/* Uma linha só, como no design: a fonte encurta com reticências, a origem fica inteira. */}
      <div className="flex w-full min-w-0 items-center gap-1.5">
        <SourceBadge sourceType={card.source_type} label={card.sourceLabel} />
        <OriginBadge origin={card.origin} originDetail={card.origin_detail} />
      </div>
      <div className="flex w-full items-center justify-between gap-2 text-caption text-text-tertiary">
        <span>{cardDateText(card)}</span>
        {card.status === 'published' && card.publishedPost && (
          <span className="inline-flex items-center gap-1 font-medium text-text-primary" aria-label="Views">
            <Eye aria-hidden className="size-3.5 text-text-secondary" />
            <Metric value={card.publishedPost.views} metric="views" />
          </span>
        )}
      </div>
    </>
  )
}

export const cardBoxClass =
  'flex w-full flex-col gap-3 rounded-md border border-border bg-surface p-3.5 text-left outline-none'

/** Card arrastável do quadro: clique ou Enter abre o editor; Espaço pega para arrastar (teclado). */
export function PipelineCard({ card, onOpen }: { card: PipelineCardItem; onOpen: (id: string) => void }) {
  const titleId = useId()
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: card.id })
  // O papel "button" do dnd-kit esconderia o título (heading) dos leitores de tela: fica o <li>.
  const a11y = { ...attributes, role: undefined, 'aria-pressed': undefined }
  const onKeyDown = (e: KeyboardEvent<HTMLLIElement>) => {
    listeners?.onKeyDown?.(e)
    if (e.key === 'Enter' && !e.defaultPrevented) onOpen(card.id)
  }
  return (
    <li
      ref={setNodeRef}
      {...a11y}
      {...listeners}
      onKeyDown={onKeyDown}
      onClick={() => onOpen(card.id)}
      aria-labelledby={titleId}
      aria-roledescription="card arrastável"
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        cardBoxClass,
        'cursor-pointer touch-manipulation transition-colors hover:border-border-strong',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        isDragging && 'opacity-40',
      )}
    >
      <PipelineCardBody card={card} titleId={titleId} />
    </li>
  )
}
