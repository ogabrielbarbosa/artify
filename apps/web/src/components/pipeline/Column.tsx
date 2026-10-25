'use client'

import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Plus } from 'lucide-react'
import { cn } from '@/lib/cn'
import { LABELS, type CardStatus } from '@/lib/labels'
import type { PipelineCardItem } from '@/lib/queries/pipeline'
import { PipelineCard } from './PipelineCard'

/** Cor do ponto de cada coluna (o quadro do design). */
export const STATUS_DOT: Record<CardStatus, string> = {
  idea: 'bg-text-secondary',
  script: 'bg-accent-blue',
  ready: 'bg-warning',
  published: 'bg-success',
}

export const columnId = (status: CardStatus) => `column:${status}`

/** Coluna do kanban: cabeçalho com contador, cards ordenáveis e "Adicionar card". */
export function Column({
  status,
  cards,
  onOpen,
  onMoveTo,
  onNew,
  showPlatform,
}: {
  status: CardStatus
  cards: PipelineCardItem[]
  onOpen: (id: string) => void
  onMoveTo?: (id: string, status: CardStatus) => void
  onNew: (status: CardStatus) => void
  /** Ícone da rede em cada card (visão "Todas"). */
  showPlatform?: boolean
}) {
  const { setNodeRef, isOver } = useDroppable({ id: columnId(status) })
  const label = LABELS.cardStatus[status]
  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      className={cn(
        // No celular, uma coluna por tela (o quadro encaixa nela ao deslizar); no desktop, 272.
        'flex w-[85vw] max-w-85 shrink-0 snap-start flex-col gap-2.5 rounded-lg border border-border bg-surface-subtle p-2.5 transition-colors md:w-68',
        'md:min-h-[calc(100dvh-196px)]',
        isOver && 'border-border-strong',
      )}
    >
      <div className="flex h-8 items-center gap-2 px-1">
        <span aria-hidden className={cn('size-2 shrink-0 rounded-full', STATUS_DOT[status])} />
        <h2 className="text-body font-medium whitespace-nowrap text-text-primary">{label}</h2>
        <span className="inline-flex h-5 items-center rounded-pill bg-accent-surface px-1.75 font-mono text-micro text-text-secondary">
          {cards.length}
        </span>
        <button
          type="button"
          onClick={() => onNew(status)}
          aria-label={`Novo card em ${label}`}
          className="ml-auto grid size-6 coarse:size-10 cursor-pointer place-items-center rounded-xs text-text-secondary outline-none hover:bg-accent-surface hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Plus aria-hidden className="size-4" />
        </button>
      </div>
      <SortableContext id={columnId(status)} items={cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
        <ul className="flex min-h-16 flex-col gap-2.5">
          {cards.map((card) => (
            <PipelineCard key={card.id} card={card} onOpen={onOpen} onMoveTo={onMoveTo} showPlatform={showPlatform} />
          ))}
        </ul>
      </SortableContext>
      <button
        type="button"
        onClick={() => onNew(status)}
        className="flex h-9 cursor-pointer items-center gap-2 rounded-sm px-2 text-sm text-text-tertiary outline-none hover:bg-accent-surface hover:text-text-secondary focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Plus aria-hidden className="size-3.5" />
        Adicionar card
      </button>
    </section>
  )
}
