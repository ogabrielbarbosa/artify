'use client'

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/cn'

/**
 * Chaves estáveis para uma lista de strings/objetos sem id (batidas, slides): o React e o
 * dnd-kit precisam de um id que acompanhe o item ao reordenar ou remover.
 */
export function useItemKeys(prefix: string, count: number) {
  const next = useRef(count)
  const [keys, setKeys] = useState(() => Array.from({ length: count }, (_, i) => `${prefix}-${i}`))
  const fresh = () => `${prefix}-${next.current++}`
  return {
    keys,
    add: () => setKeys((k) => [...k, fresh()]),
    insertAfter: (i: number) => setKeys((k) => [...k.slice(0, i + 1), fresh(), ...k.slice(i + 1)]),
    remove: (i: number) => setKeys((k) => k.filter((_, j) => j !== i)),
    move: (from: number, to: number) => setKeys((k) => arrayMove(k, from, to)),
  }
}

/** Lista vertical reordenável pela alça (mouse, toque ou teclado). */
export function SortableList({
  id,
  label,
  keys,
  onMove,
  className,
  children,
}: {
  /** Id do DndContext (um por lista). */
  id: string
  label: string
  keys: string[]
  onMove: (from: number, to: number) => void
  className?: string
  children: ReactNode
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    const from = keys.indexOf(String(active.id))
    const to = keys.indexOf(String(over.id))
    if (from >= 0 && to >= 0) onMove(from, to)
  }
  return (
    <DndContext id={id} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={keys} strategy={verticalListSortingStrategy}>
        <ol aria-label={label} className={cn('flex flex-col gap-2', className)}>
          {children}
        </ol>
      </SortableContext>
    </DndContext>
  )
}

/** Item da lista: `children` recebe a alça já ligada ao arraste. */
export function SortableItem({
  id,
  handleLabel,
  className,
  children,
}: {
  id: string
  handleLabel: string
  className?: string
  children: (handle: ReactNode) => ReactNode
}) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id })
  const handle = (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      aria-label={handleLabel}
      className="grid size-6 coarse:size-10 shrink-0 cursor-grab touch-none place-items-center rounded-xs text-text-tertiary outline-none hover:text-text-secondary focus-visible:outline-2 focus-visible:outline-ring"
    >
      <GripVertical aria-hidden className="size-3.5" />
    </button>
  )
  return (
    <li
      ref={setNodeRef}
      data-sortable-id={id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(isDragging && 'relative z-10 opacity-80', className)}
    >
      {children(handle)}
    </li>
  )
}
