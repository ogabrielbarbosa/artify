'use client'

import { GalleryHorizontal, LayoutTemplate } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui'
import type { CanvasSummary, CarouselContent } from '@/lib/queries/pipeline'

const CANVAS_STATE: Record<CanvasSummary['state'], string> = {
  fresh: 'Imagens prontas',
  stale: 'Imagens desatualizadas',
  none: 'Imagens por gerar',
}
import { contentHeadingClass } from './ReelFields'

/**
 * Conteúdo do Carrossel/Documento no painel da pipeline, só leitura (H): os
 * slides se editam no editor de carrossel, onde o assistente também escreve ao vivo.
 */
export function CarouselSummary({
  cardId,
  content,
  title = 'Conteúdo do Carrossel',
  canvas = null,
}: {
  cardId: string | null
  content: CarouselContent
  title?: string
  /** Carrossel do Canva: editado no app de desktop, não no editor do site. */
  canvas?: CanvasSummary | null
}) {
  const slides = content.slides
  if (canvas) {
    return (
      <section aria-label={title} className="flex flex-col gap-4">
        <h2 className={contentHeadingClass}>{title}</h2>
        <div className="flex flex-col gap-2 rounded-md border border-border bg-input px-3 py-3">
          <p className="flex items-center gap-2 text-sm text-text-primary">
            <LayoutTemplate aria-hidden className="size-4 text-text-secondary" />
            Este carrossel é do Canva — abra no app artify para editar.
          </p>
          <p className="flex flex-wrap items-center gap-2 text-caption text-text-secondary">
            <span>{canvas.pages === 1 ? '1 página' : `${canvas.pages} páginas`}</span>
            <span aria-hidden>·</span>
            <span className={canvas.state === 'fresh' ? 'text-success' : canvas.state === 'stale' ? 'text-warning' : ''}>{CANVAS_STATE[canvas.state]}</span>
          </p>
        </div>
        {content.caption && (
          <div className="flex flex-col gap-1 text-sm">
            <span className="text-text-tertiary">Legenda</span>
            <p className="whitespace-pre-line text-text-primary">{content.caption}</p>
          </div>
        )}
      </section>
    )
  }
  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={contentHeadingClass}>{title}</h2>
        {cardId ? (
          <Button size="sm" icon={GalleryHorizontal} asChild>
            <Link href={`/carrosseis/${cardId}`}>Abrir no editor de carrossel</Link>
          </Button>
        ) : (
          <span className="text-caption text-text-tertiary">Dê um título para salvar e abrir o editor de carrossel.</span>
        )}
      </div>
      {slides.length === 0 ? (
        <p className="text-sm text-text-tertiary">Sem slides ainda. Abra o editor de carrossel e peça ao seu assistente para escrever.</p>
      ) : (
        <ol aria-label="Slides" className="flex flex-col gap-1.5">
          {slides.map((s, i) => (
            <li key={(s as { id?: string }).id ?? i} className="flex gap-3 rounded-md border border-border bg-input px-3 py-2">
              <span aria-hidden className="w-5 shrink-0 font-display text-sm text-text-tertiary">
                {i + 1}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-medium text-text-primary">{s.title || 'Sem título'}</span>
                {s.body && <span className="line-clamp-2 text-caption text-text-secondary">{s.body}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
      {content.cta && (
        <p className="text-sm">
          <span className="text-text-tertiary">CTA: </span>
          <span className="text-text-primary">{content.cta}</span>
        </p>
      )}
      {content.caption && (
        <div className="flex flex-col gap-1 text-sm">
          <span className="text-text-tertiary">Legenda</span>
          <p className="whitespace-pre-line text-text-primary">{content.caption}</p>
        </div>
      )}
    </section>
  )
}
