'use client'

import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui'
import { cn } from '@/lib/cn'
import type { EditorSlide } from '@/lib/queries/carousel-editor'

/** Tira de slides (H): miniaturas ao vivo, mover, duplicar, tirar e adicionar. */
export function SlideStrip({
  slides,
  svgs,
  selected,
  touched,
  locked,
  onSelect,
  onMove,
  onDuplicate,
  onRemove,
  onAdd,
}: {
  slides: EditorSlide[]
  svgs: (string | null)[]
  selected: string | null
  touched: Set<string>
  locked: boolean
  onSelect: (id: string) => void
  onMove: (index: number, to: number) => void
  onDuplicate: (index: number) => void
  onRemove: (index: number) => void
  onAdd: () => void
}) {
  return (
    <div className="flex flex-col gap-2">
      <ol aria-label="Slides" className="flex gap-2 overflow-x-auto md:flex-col md:overflow-visible">
        {slides.map((s, i) => {
          const n = i + 1
          return (
            <li
              key={s.id}
              data-touched={touched.has(s.id) ? 'true' : undefined}
              className={cn(
                'group flex shrink-0 gap-2 rounded-md border p-1.5 transition-colors',
                selected === s.id ? 'border-brand bg-surface' : 'border-border',
                touched.has(s.id) && 'ring-2 ring-brand',
              )}
            >
              <button type="button" onClick={() => onSelect(s.id)} aria-label={`Slide ${n}`} className="flex items-start gap-2 text-left">
                <span className="grid aspect-[4/5] w-14 shrink-0 place-items-center overflow-hidden rounded-xs bg-muted">
                  {svgs[i] ? <img src={svgs[i]!} alt="" className="size-full object-cover" /> : <span className="text-caption text-text-tertiary">{n}</span>}
                </span>
                <span className="hidden w-28 min-w-0 flex-col md:flex">
                  <span className="text-caption text-text-tertiary">{n}</span>
                  <span className="line-clamp-2 text-caption text-text-primary">{s.title || s.body || 'Vazio'}</span>
                </span>
              </button>
              {!locked && (
                <div className="flex flex-col gap-0.5">
                  <Button size="icon-sm" variant="ghost" aria-label={`Mover slide ${n} para cima`} disabled={i === 0} onClick={() => onMove(i, i - 1)}>
                    <ArrowUp aria-hidden />
                  </Button>
                  <Button size="icon-sm" variant="ghost" aria-label={`Mover slide ${n} para baixo`} disabled={i === slides.length - 1} onClick={() => onMove(i, i + 1)}>
                    <ArrowDown aria-hidden />
                  </Button>
                  <Button size="icon-sm" variant="ghost" aria-label={`Duplicar slide ${n}`} onClick={() => onDuplicate(i)}>
                    <Copy aria-hidden />
                  </Button>
                  <Button size="icon-sm" variant="ghost" aria-label={`Tirar slide ${n}`} onClick={() => onRemove(i)}>
                    <Trash2 aria-hidden />
                  </Button>
                </div>
              )}
            </li>
          )
        })}
      </ol>
      {!locked && (
        <Button variant="secondary" size="sm" icon={Plus} onClick={onAdd}>
          Adicionar slide
        </Button>
      )}
    </div>
  )
}
