'use client'

import type { El } from '@repo/render/layout'
import { Scissors } from 'lucide-react'
import { memo, useEffect, useRef, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { SLIDE_W, SlideView } from './SlideView'

const THUMB_W = 72
const THUMB_W_MOBILE = 34

export type RailItem = {
  id: string
  el: El | null | undefined
  /** Texto cortado neste slide. */
  cut: boolean
  /** Mexido agora por outra pessoa ou pelo Claude (destaque). */
  touched?: boolean
  /** Criado agora (selo "novo"). */
  fresh?: boolean
  /** O Claude ainda está criando (esqueleto, "N · criando"). */
  creating?: boolean
}

/**
 * Faixa: miniaturas (o mesmo `SlideView`, pequeno), selo de aviso e "novo". Sem
 * arrastar nem botões de estrutura: criar e reordenar é com o Claude.
 */
export function SlideRail({
  items,
  index,
  onIndex,
  limit,
  right,
}: {
  items: RailItem[]
  index: number
  onIndex(i: number): void
  /** "até 20 no Instagram". */
  limit: string
  /** Lado direito no computador (atalhos do Visual). */
  right?: ReactNode
}) {
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-rail="${index}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [index])

  return (
    <div className="flex h-16.5 shrink-0 items-center gap-6 border-t border-border bg-bg px-4 md:h-35 md:px-6">
      <div className="hidden w-55 shrink-0 flex-col gap-1 md:flex">
        <p className="text-sm text-text-primary">{items.length === 1 ? '1 slide' : `${items.length} slides`} · peça ao Claude para adicionar ou reordenar</p>
        <p className="text-caption text-text-tertiary">{limit}</p>
      </div>
      <ol ref={list} aria-label="Slides" className="flex min-w-0 flex-1 items-start gap-1.5 overflow-x-auto py-1 [scrollbar-width:none] md:justify-center-safe md:gap-3">
        {items.map((it, i) => {
          const current = i === index
          return (
            <li key={it.id} data-rail={i} data-touched={it.touched || undefined} className="flex shrink-0 flex-col items-center gap-1.5">
              <button
                type="button"
                aria-label={`Slide ${i + 1}`}
                aria-current={current || undefined}
                onClick={() => onIndex(i)}
                className={cn(
                  'relative cursor-pointer rounded-[6px] border-2 p-0.5 transition-colors',
                  current ? 'border-brand' : it.cut ? 'border-warning' : it.touched ? 'border-brand-orange' : 'border-transparent hover:border-border-strong',
                )}
              >
                {it.creating ? <SkeletonThumb /> : <Thumb el={it.el} />}
                {it.cut && (
                  <span
                    aria-label="Texto cortado"
                    className="absolute -top-2 -right-2 grid size-4.5 place-items-center rounded-full bg-warning text-brand-foreground"
                  >
                    <Scissors aria-hidden className="size-2.5" />
                  </span>
                )}
                {it.fresh && (
                  <span className="absolute -top-2.5 right-1 rounded-[4px] bg-brand-orange px-1.5 text-micro font-medium text-brand-orange-foreground">
                    novo
                  </span>
                )}
              </button>
              <span
                className={cn(
                  'hidden text-micro md:block',
                  current ? 'text-brand' : it.cut ? 'text-warning' : it.creating ? 'text-brand-orange' : 'text-text-tertiary',
                )}
              >
                {it.creating ? `${i + 1} · criando` : i + 1}
              </span>
            </li>
          )
        })}
      </ol>
      {right && <div className="hidden shrink-0 items-center gap-3 md:flex">{right}</div>}
    </div>
  )
}

/** Miniatura do slide que o Claude ainda está criando. */
function SkeletonThumb() {
  return (
    <div data-skeleton="" className="flex aspect-[4/5] w-8.5 flex-col justify-center gap-1 rounded-[3px] bg-white/5 px-1.5 md:w-18 md:gap-1.5 md:px-2.5">
      {[70, 90, 55].map((w, k) => (
        <span key={k} className="h-0.5 rounded-[2px] bg-white/10 md:h-1" style={{ width: `${w}%` }} />
      ))}
    </div>
  )
}

/** Miniatura: no celular menor, pela mesma árvore. */
const Thumb = memo(function Thumb({ el }: { el: El | null | undefined }) {
  if (!el) return <div className="aspect-[4/5] w-8.5 animate-pulse rounded-[3px] bg-accent-surface md:w-18" />
  return (
    <>
      <SlideView el={el} scale={THUMB_W_MOBILE / SLIDE_W} className="rounded-[3px] md:hidden" />
      <SlideView el={el} scale={THUMB_W / SLIDE_W} className="hidden rounded-[3px] md:block" />
    </>
  )
})
