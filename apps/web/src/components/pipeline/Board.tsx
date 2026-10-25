'use client'

import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core'
import { arrayMove, sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { useRef, useState } from 'react'
import { useToast } from '@/components/ui'
import { cn } from '@/lib/cn'
import { LABELS, type CardStatus } from '@/lib/labels'
import { CARD_STATUSES, useMoveCard, type PipelineCardItem, type PipelineColumns } from '@/lib/queries/pipeline'
import { Column, STATUS_DOT } from './Column'
import { planMoveTo } from './MoveToMenu'
import { cardBoxClass, PipelineCardBody } from './PipelineCard'

type Drag = {
  id: string
  /** Coluna de onde o card saiu. */
  from: CardStatus
  /** O quadro como a pessoa está vendo durante o arraste. */
  columns: PipelineColumns
  /** Soltou e mandou mover: segura a vista até o cache otimista chegar. */
  done?: boolean
}

/** Coluna de um id do dnd-kit: um card (procura nas colunas) ou a própria coluna (`column:<status>`). */
function statusOf(columns: PipelineColumns, id: UniqueIdentifier): CardStatus | null {
  const key = String(id)
  if (key.startsWith('column:')) return key.slice('column:'.length) as CardStatus
  return CARD_STATUSES.find((s) => columns[s].some((c) => c.id === key)) ?? null
}

function titleOf(columns: PipelineColumns, id: UniqueIdentifier): string {
  for (const s of CARD_STATUSES) {
    const c = columns[s].find((x) => x.id === String(id))
    if (c) return c.title
  }
  return 'card'
}

/**
 * Kanban (mapa §5.1): arrastar entre colunas e reordenar → `POST /v1/pipeline/:id/move` com os
 * vizinhos de destino. Soltar em Publicado sem post ligado não move: abre o editor no seletor de post.
 */
export function Board({
  columns,
  onOpen,
  onNew,
  onNeedsPublishedPost,
  showPlatform,
}: {
  columns: PipelineColumns
  onOpen: (id: string) => void
  onNew: (status: CardStatus) => void
  onNeedsPublishedPost: (id: string) => void
  /** Ícone da rede em cada card (visão "Todas"). */
  showPlatform?: boolean
}) {
  const move = useMoveCard()
  const { toast } = useToast()
  const [drag, setDragState] = useState<Drag | null>(null)
  // Os handlers leem daqui: o estado do React pode não ter re-renderizado entre dois eventos.
  const dragRef = useRef<Drag | null>(null)
  const setDrag = (d: Drag | null) => {
    dragRef.current = d
    setDragState(d)
  }

  // Chegou o quadro novo (otimista ou do servidor): a vista do arraste já não precisa ficar.
  const [seen, setSeen] = useState(columns)
  if (seen !== columns) {
    setSeen(columns)
    // Só o estado: os handlers não rodam até o próximo onDragStart, que regrava o ref.
    if (drag?.done) setDragState(null)
  }

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      // Enter abre o card; Espaço pega e solta (Enter não solta: abriria o editor).
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space'] },
    }),
  )

  const view = drag?.columns ?? columns

  const failedMove = () =>
    toast({ title: 'Não deu para mover o card', description: 'Ele voltou para onde estava.', tone: 'error' })

  /** "Mover para…" do card: topo da coluna de destino; Publicado sem post abre o seletor. */
  function moveTo(id: string, status: CardStatus) {
    const plan = planMoveTo(columns, id, status)
    if (!plan) return
    if (plan.kind === 'needs_post') return onNeedsPublishedPost(id)
    move.mutate(plan.input, { onError: failedMove })
  }

  // Celular: uma coluna por tela; a fileira de cima diz qual está à vista e leva às outras.
  const scroller = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(0)
  const columnStep = () => {
    const first = scroller.current?.firstElementChild as HTMLElement | null
    return first ? first.offsetWidth + 16 : 1
  }
  const onScroll = () => {
    const el = scroller.current
    if (el) setVisible(Math.min(CARD_STATUSES.length - 1, Math.round(el.scrollLeft / columnStep())))
  }
  const goTo = (i: number) => scroller.current?.scrollTo({ left: i * columnStep(), behavior: 'smooth' })
  const active = drag && !drag.done ? CARD_STATUSES.flatMap((s) => drag.columns[s]).find((c) => c.id === drag.id) : null

  function onDragStart({ active: a }: DragStartEvent) {
    const from = statusOf(columns, a.id)
    if (from) setDrag({ id: String(a.id), from, columns })
  }

  function onDragOver({ active: a, over }: DragOverEvent) {
    const d = dragRef.current
    if (!d || !over) return
    const fromS = statusOf(d.columns, a.id)
    const toS = statusOf(d.columns, over.id)
    if (!fromS || !toS || fromS === toS) return
    const item = d.columns[fromS].find((c) => c.id === String(a.id))
    if (!item) return
    const target = d.columns[toS].filter((c) => c.id !== item.id)
    const overIndex = target.findIndex((c) => c.id === String(over.id))
    target.splice(overIndex >= 0 ? overIndex : target.length, 0, { ...item, status: toS })
    setDrag({
      ...d,
      columns: { ...d.columns, [fromS]: d.columns[fromS].filter((c) => c.id !== item.id), [toS]: target },
    })
  }

  function onDragEnd({ active: a, over }: DragEndEvent) {
    const d = dragRef.current
    if (!d || !over) return setDrag(null)
    const status = statusOf(d.columns, a.id)
    if (!status) return setDrag(null)
    let list = d.columns[status]
    const from = list.findIndex((c) => c.id === d.id)
    const to = list.findIndex((c) => c.id === String(over.id))
    if (to >= 0 && to !== from) list = arrayMove(list, from, to)
    const index = list.findIndex((c) => c.id === d.id)
    const card = list[index]!

    const unchanged = status === d.from && columns[status].findIndex((c) => c.id === d.id) === index
    if (unchanged) return setDrag(null)
    if (status === 'published' && d.from !== 'published' && !card.published_post_id) {
      setDrag(null)
      onNeedsPublishedPost(card.id)
      return
    }
    setDrag({ ...d, columns: { ...d.columns, [status]: list }, done: true })
    move.mutate(
      {
        id: card.id,
        status,
        beforeCardId: list[index - 1]?.id ?? null,
        afterCardId: list[index + 1]?.id ?? null,
      },
      {
        onError: () => {
          setDrag(null)
          failedMove()
        },
      },
    )
  }

  const announcements: Announcements = {
    onDragStart: ({ active: a }) => `Pegou o card ${titleOf(view, a.id)}.`,
    onDragOver: ({ active: a, over }) => {
      const s = over ? statusOf(view, over.id) : null
      return s ? `Card ${titleOf(view, a.id)} sobre a coluna ${LABELS.cardStatus[s]}.` : undefined
    },
    onDragEnd: ({ active: a, over }) => {
      const s = over ? statusOf(view, over.id) : null
      return s ? `Card ${titleOf(view, a.id)} solto em ${LABELS.cardStatus[s]}.` : `Card ${titleOf(view, a.id)} solto.`
    },
    onDragCancel: ({ active: a }) => `Arraste cancelado. O card ${titleOf(view, a.id)} voltou.`,
  }

  return (
    <DndContext
      id="board"
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDrag(null)}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            'Enter abre o card. Para arrastar, aperte Espaço, mova com as setas e aperte Espaço de novo para soltar; Esc cancela.',
        },
      }}
    >
      <nav aria-label="Colunas" className="-mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4 md:hidden">
        {CARD_STATUSES.map((s, i) => (
          <button
            key={s}
            type="button"
            onClick={() => goTo(i)}
            aria-current={visible === i ? 'true' : undefined}
            className={cn(
              'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-pill border px-3 text-caption font-medium whitespace-nowrap outline-none focus-visible:outline-2 focus-visible:outline-ring',
              visible === i ? 'border-border-strong bg-accent-surface text-text-primary' : 'border-border text-text-secondary',
            )}
          >
            <span aria-hidden className={cn('size-1.5 rounded-full', STATUS_DOT[s])} />
            {LABELS.cardStatus[s]}
            <span className="font-mono text-micro text-text-tertiary">{view[s].length}</span>
          </button>
        ))}
      </nav>
      {/* O quadro rola na horizontal dentro dele; a página nunca. No celular encaixa coluna a coluna (menos durante o arraste). */}
      <div
        ref={scroller}
        onScroll={onScroll}
        className={cn(
          '-mx-4 flex scroll-px-4 gap-4 overflow-x-auto overscroll-x-contain px-4 pb-2 md:-mx-8 md:px-8',
          !drag && 'max-md:snap-x max-md:snap-mandatory',
        )}
      >
        {CARD_STATUSES.map((s) => (
          <Column key={s} status={s} cards={view[s]} onOpen={onOpen} onMoveTo={moveTo} onNew={onNew} showPlatform={showPlatform} />
        ))}
      </div>
      <DragOverlay>
        {active ? (
          <div className={`${cardBoxClass} w-64.5 rotate-2 cursor-grabbing border-border-strong shadow-overlay`}>
            <PipelineCardBody card={active as PipelineCardItem} showPlatform={showPlatform} />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  )
}
