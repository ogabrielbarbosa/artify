'use client'

import { arrayMove } from '@dnd-kit/sortable'
import { Copy, Plus, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { Input, Textarea } from '@/components/ui'
import type { CarouselContent, CarouselSlide, DocumentContent } from '@/lib/queries/pipeline'
import { contentHeadingClass, listRowButtonClass } from './ReelFields'
import { SortableItem, SortableList, useItemKeys } from './SortableList'

/** Conteúdo do Carrossel (mapa §5.2): slides com título e texto (adicionar, duplicar, remover, reordenar) e CTA. */
export function CarouselFields({
  content,
  onChange,
  title = 'Conteúdo do Carrossel',
  children,
}: {
  content: CarouselContent
  onChange: (patch: Partial<CarouselContent>) => void
  title?: string
  /** Campos próprios do formato, depois do CTA (ex.: legenda do documento). */
  children?: ReactNode
}) {
  const keys = useItemKeys('slide', content.slides.length)
  const slides = content.slides
  const setSlide = (i: number, patch: Partial<CarouselSlide>) =>
    onChange({ slides: slides.map((s, j) => (j === i ? { ...s, ...patch } : s)) })

  return (
    <section aria-label={title} className="flex flex-col gap-5">
      <h2 className={contentHeadingClass}>{title}</h2>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-body font-medium text-text-primary">Slides</span>
          <span className="text-caption text-text-tertiary">
            {slides.length} {slides.length === 1 ? 'slide' : 'slides'}
          </span>
        </div>
        <SortableList
          id="slides"
          label="Slides"
          keys={keys.keys}
          onMove={(from, to) => {
            keys.move(from, to)
            onChange({ slides: arrayMove(slides, from, to) })
          }}
        >
          {keys.keys.map((key, i) => {
            const n = i + 1
            const slide = slides[i] ?? { title: '', body: '' }
            return (
              <SortableItem key={key} id={key} handleLabel={`Arrastar slide ${n}`}>
                {(handle) => (
                  <div className="flex items-start gap-3 rounded-md border border-input-border bg-input p-3 focus-within:border-ring">
                    <div className="pt-0.5">{handle}</div>
                    <span
                      aria-hidden
                      className="grid h-15 w-12 shrink-0 place-items-center rounded-sm border border-border bg-accent-surface font-display text-h3 font-medium text-text-primary"
                    >
                      {n}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <input
                        aria-label={`Título do slide ${n}`}
                        placeholder="Título do slide"
                        value={slide.title}
                        onChange={(e) => setSlide(i, { title: e.target.value })}
                        className="w-full bg-transparent text-body font-medium text-text-primary outline-none placeholder:text-text-tertiary"
                      />
                      <textarea
                        aria-label={`Texto do slide ${n}`}
                        placeholder="Texto do slide"
                        value={slide.body}
                        rows={2}
                        onChange={(e) => setSlide(i, { body: e.target.value })}
                        className="w-full resize-none bg-transparent text-sm leading-[1.45] text-text-secondary outline-none placeholder:text-text-tertiary"
                      />
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Duplicar slide ${n}`}
                        onClick={() => {
                          keys.insertAfter(i)
                          onChange({ slides: [...slides.slice(0, i + 1), { ...slide }, ...slides.slice(i + 1)] })
                        }}
                        className={listRowButtonClass}
                      >
                        <Copy aria-hidden className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remover slide ${n}`}
                        onClick={() => {
                          keys.remove(i)
                          onChange({ slides: slides.filter((_, j) => j !== i) })
                        }}
                        className={listRowButtonClass}
                      >
                        <Trash2 aria-hidden className="size-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </SortableItem>
            )
          })}
        </SortableList>
        <button
          type="button"
          onClick={() => {
            keys.add()
            onChange({ slides: [...slides, { title: '', body: '' }] })
          }}
          className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border-strong text-body text-text-secondary outline-none hover:bg-accent-surface hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Plus aria-hidden className="size-3.5" />
          Adicionar slide
        </button>
      </div>
      <Input
        label="CTA"
        placeholder="O que a pessoa deve fazer no fim"
        value={content.cta ?? ''}
        onChange={(e) => onChange({ cta: e.target.value })}
      />
      {children}
    </section>
  )
}

/** Documento (PDF em páginas) do LinkedIn: os slides do carrossel mais a legenda do post. */
export function DocumentFields({
  content,
  onChange,
}: {
  content: DocumentContent
  onChange: (patch: Partial<DocumentContent>) => void
}) {
  return (
    <CarouselFields content={content} onChange={onChange} title="Conteúdo do Documento">
      <Textarea
        label="Legenda"
        placeholder="O texto do post que acompanha o documento"
        value={content.caption ?? ''}
        onChange={(e) => onChange({ caption: e.target.value })}
        rows={4}
      />
    </CarouselFields>
  )
}
