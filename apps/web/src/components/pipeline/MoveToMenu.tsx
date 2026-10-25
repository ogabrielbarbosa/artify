'use client'

import { ArrowRightLeft } from 'lucide-react'
import type { SyntheticEvent } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui'
import { LABELS, type CardStatus } from '@/lib/labels'
import { CARD_STATUSES, type MoveInput, type PipelineColumns } from '@/lib/queries/pipeline'

export type MovePlan = { kind: 'move'; input: MoveInput } | { kind: 'needs_post' }

/**
 * "Mover para…": o card vai para o topo da coluna de destino. Publicado sem post ligado não move
 * (como no arraste): pede o post. `null` quando não há o que fazer.
 */
export function planMoveTo(columns: PipelineColumns, id: string, status: CardStatus): MovePlan | null {
  const from = CARD_STATUSES.find((s) => columns[s].some((c) => c.id === id))
  if (!from || from === status) return null
  const card = columns[from].find((c) => c.id === id)!
  if (status === 'published' && !card.published_post_id) return { kind: 'needs_post' }
  return { kind: 'move', input: { id, status, beforeCardId: null, afterCardId: columns[status][0]?.id ?? null } }
}

// O menu mora dentro do card arrastável: nada aqui abre o card nem começa um arraste (o portal
// do Radix ainda propaga os eventos do React até o <li>).
const stop = (e: SyntheticEvent) => e.stopPropagation()

/** Botão do card com os outros status: o caminho sem arrastar (toque, teclado). */
export function MoveToMenu({
  current,
  title,
  onSelect,
}: {
  current: CardStatus
  title: string
  onSelect: (status: CardStatus) => void
}) {
  return (
    <span className="contents" onClick={stop} onKeyDown={stop} onPointerDown={stop} onMouseDown={stop} onTouchStart={stop}>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Mover ${title}`}
          className="-m-1 grid size-7 shrink-0 cursor-pointer place-items-center rounded-xs text-text-tertiary outline-none hover:bg-accent-surface hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring coarse:size-10"
        >
          <ArrowRightLeft aria-hidden className="size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-52">
          <DropdownMenuLabel>Mover para</DropdownMenuLabel>
          {CARD_STATUSES.filter((s) => s !== current).map((s) => (
            <DropdownMenuItem key={s} onSelect={() => onSelect(s)}>
              {LABELS.cardStatus[s]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  )
}
