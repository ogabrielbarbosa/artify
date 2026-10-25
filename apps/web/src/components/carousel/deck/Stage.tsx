'use client'

import type { El } from '@repo/render/layout'
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import type { DeckEditing, DeckField } from './elToReact'
import { SLIDE_H, SLIDE_W, SlideView } from './SlideView'

/** Vizinho do slide atual no computador (337 de 456 no Pencil). */
const NEIGHBOR = 0.74
/** Altura reservada fora do slide: barra "Slide N de M", dica e respiro. */
const RESERVED_H = 150
/** Mais o aviso de corte (cartão de ~2 linhas + espaço), quando aparece. */
const BELOW_H = 84
/** Margem lateral do slide no celular (scroll-snap). */
const MOBILE_GUTTER = 48
const FALLBACK_SCALE = 0.42

/** Linha de corte no campo cortado (desenhada no espaço do slide, 1080 px). */
const CUT_CSS = (['title', 'body', 'cta'] as const)
  .map(
    (f) =>
      `[data-cut~="${f}"] [data-field="${f}"]{position:relative}` +
      `[data-cut~="${f}"] [data-field="${f}"]::after{content:"";position:absolute;left:-24px;right:-24px;bottom:-8px;height:5px;background:var(--color-warning)}`,
  )
  .join('\n')

/** Escala do slide pelo espaço do Palco: altura no computador, largura no celular. */
function useStageScale(extra: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(FALLBACK_SCALE)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      const { width, height } = el.getBoundingClientRect()
      if (!width || !height) return
      const byH = (height - RESERVED_H - extra) / SLIDE_H
      const byW = (width - MOBILE_GUTTER) / SLIDE_W
      setScale(Math.max(0.15, Math.min(byH, byW, 0.6)))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [extra])
  return { ref, scale }
}

/** Slide mais perto do meio da faixa (celular). */
function nearest(t: HTMLDivElement, fallback: number): number {
  const mid = t.scrollLeft + t.clientWidth / 2
  let best = fallback
  let dist = Infinity
  t.querySelectorAll<HTMLElement>('[data-stage-slide]').forEach((c) => {
    const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid)
    if (d < dist) {
      dist = d
      best = Number(c.dataset.stageSlide)
    }
  })
  return best
}

export type StageProps = {
  els: (El | null | undefined)[]
  index: number
  onIndex(i: number): void
  editing: DeckEditing | null
  /** Clique num texto do slide atual; ausente = só leitura. */
  onFieldClick?: (slide: number, field: DeckField) => void
  renderEditor(field: DeckField, node: El, slide: number): ReactNode
  /** Campos cortados no slide atual (linha de corte). */
  cut: DeckField[]
  /** Etiqueta ao lado de "Slide N de M" (ex.: "Seguindo o Claude", no ao vivo). */
  barExtra?: ReactNode
  /** Abaixo do slide (ex.: o aviso de corte). */
  below?: ReactNode
  /** Campo que o Claude está escrevendo (ao vivo). */
  writing?: DeckEditing | null
  /** Slides que o Claude ainda está criando (esqueleto no lugar do desenho). */
  skeletons?: boolean[]
  /** Clique no esqueleto do slide atual: a pessoa assume o texto. */
  onSkeletonClick?: (slide: number) => void
}

/**
 * Palco: o slide atual grande, os vizinhos apagados dos lados e ← → (computador);
 * no celular, todos numa faixa com scroll-snap, pontos e "deslize para trocar".
 */
export function Stage({ els, index, onIndex, editing, onFieldClick, renderEditor, cut, barExtra, below, writing, skeletons, onSkeletonClick }: StageProps) {
  const { ref, scale } = useStageScale(below ? BELOW_H : 0)
  const track = useRef<HTMLDivElement>(null)
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null)
  const total = els.length
  const w = SLIDE_W * scale

  // Celular: a faixa rola até o slide atual quando ele muda por fora (setas, faixa, Claude).
  useEffect(() => {
    const t = track.current
    if (!t || getComputedStyle(t).overflowX !== 'auto') return
    const child = t.querySelector<HTMLElement>(`[data-stage-slide="${index}"]`)
    if (!child || nearest(t, index) === index) return
    t.scrollTo({ left: child.offsetLeft - (t.clientWidth - child.offsetWidth) / 2, behavior: 'smooth' })
  }, [index])

  const onScroll = () => {
    const t = track.current
    if (!t || getComputedStyle(t).overflowX !== 'auto') return
    if (settle.current) clearTimeout(settle.current)
    settle.current = setTimeout(() => {
      const n = nearest(t, index)
      if (n !== index) onIndex(n)
    }, 120)
  }

  const shrink = { '--shrink': `${-(w * (1 - NEIGHBOR)) / 2}px`, '--slide-w': `${w}px` } as CSSProperties

  return (
    <div
      ref={ref}
      style={shrink}
      className="relative flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-3.5 overflow-hidden bg-[radial-gradient(ellipse_60%_45%_at_50%_45%,#1c1c20_0%,#000000_100%)] md:bg-[radial-gradient(ellipse_45%_55%_at_50%_50%,#1c1c20_0%,#000000_100%)]"
    >
      <style>{CUT_CSS}</style>
      <div className="hidden h-9 items-center gap-1 rounded-pill bg-popover pr-1.5 pl-3.5 md:flex">
        <span className="pr-2 text-caption font-medium text-text-primary">
          Slide {index + 1} de {total}
        </span>
        {barExtra}
      </div>

      <div
        ref={track}
        onScroll={onScroll}
        className={cn(
          'flex w-full snap-x snap-mandatory items-center gap-3 overflow-x-auto px-6 [scrollbar-width:none]',
          'md:snap-none md:justify-center md:gap-10 md:overflow-x-hidden md:px-0',
        )}
      >
        {index === 0 && <Spacer w={w} />}
        {els.map((el, i) => {
          const far = Math.abs(i - index) > 1
          const current = i === index
          return (
            <section
              key={i}
              data-stage-slide={i}
              aria-label={current ? 'Slide atual' : `Slide ${i + 1}`}
              aria-current={current || undefined}
              onClick={current ? undefined : () => onIndex(i)}
              className={cn(
                'shrink-0 snap-center overflow-hidden rounded-[6px] transition-[opacity,transform] duration-200',
                far && 'md:hidden',
                !current && 'cursor-pointer opacity-35 md:mx-[var(--shrink)] md:scale-[0.74] md:opacity-40',
              )}
              data-cut={current && cut.length ? cut.join(' ') : undefined}
              style={{ width: w, height: SLIDE_H * scale }}
            >
              {skeletons?.[i] ? (
                <SkeletonSlide n={i + 1} {...(current && onSkeletonClick ? { onClick: () => onSkeletonClick(i) } : {})} />
              ) : el ? (
                <SlideView
                  el={el}
                  scale={scale}
                  writing={writing && writing.slide === i ? writing : null}
                  {...(current && editing ? { editing } : {})}
                  {...(current && onFieldClick ? { onFieldClick: (f: DeckField) => onFieldClick(i, f) } : {})}
                  {...(current ? { renderEditor: (f: DeckField, node: El) => renderEditor(f, node, i) } : {})}
                />
              ) : (
                <div className="size-full animate-pulse bg-accent-surface" />
              )}
            </section>
          )
        })}
        {index === total - 1 && <Spacer w={w} />}
      </div>

      <button
        type="button"
        aria-label="Slide anterior"
        disabled={index === 0}
        onClick={() => onIndex(index - 1)}
        className="absolute top-1/2 left-8 hidden size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-pill border border-border-strong bg-bg-deep/70 text-text-primary backdrop-blur-sm hover:bg-accent-surface disabled:pointer-events-none disabled:opacity-30 md:grid"
      >
        <ChevronLeft aria-hidden className="size-4" />
      </button>
      <button
        type="button"
        aria-label="Próximo slide"
        disabled={index >= total - 1}
        onClick={() => onIndex(index + 1)}
        className="absolute top-1/2 right-8 hidden size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-pill border border-border-strong bg-bg-deep/70 text-text-primary backdrop-blur-sm hover:bg-accent-surface disabled:pointer-events-none disabled:opacity-30 md:grid"
      >
        <ChevronRight aria-hidden className="size-4" />
      </button>

      {below}

      {/* Celular: pontos e dica. */}
      <div className="flex items-center gap-1.25 md:hidden" aria-hidden>
        {els.map((_, i) => (
          <span key={i} className={cn('h-1.25 rounded-[3px]', i === index ? 'w-4 bg-brand' : 'w-1.25 bg-border-strong')} />
        ))}
      </div>
      <p className="text-caption text-text-tertiary md:hidden">
        {onFieldClick ? 'Toque no texto para editar · deslize para trocar' : 'Deslize para trocar'}
      </p>
      <p className="hidden items-center gap-3.5 text-caption text-text-tertiary md:flex">
        {onFieldClick && (
          <>
            <Hint k="Clique" t="no texto para editar" />
            <Hint k="Esc" t="para sair" />
          </>
        )}
        <Hint k="← →" t="troca de slide" />
      </p>
    </div>
  )
}

/** Slide que o Claude ainda está criando: linhas cinza e o selo (MJkXR). */
function SkeletonSlide({ n, onClick }: { n: number; onClick?: () => void }) {
  return (
    <div
      data-skeleton=""
      onClick={onClick}
      className={cn(
        'flex size-full flex-col justify-center gap-[3.2%] rounded-[6px] bg-white/5 p-[7%] outline outline-1 -outline-offset-1 outline-brand-orange/40',
        onClick && 'cursor-text',
      )}
    >
      <div className="flex items-center gap-[4%]">
        <span className="aspect-square w-[9%] rounded-full bg-white/8" />
        <span className="h-2 w-[25%] rounded-[4px] bg-white/8" />
      </div>
      {[60, 48, 54, 29].map((w, k) => (
        <span key={k} className="h-2.5 rounded-[4px] bg-white/8" style={{ width: `${w}%` }} />
      ))}
      <span className="flex items-center gap-1.5 pt-1.5 text-caption text-brand-orange">
        <Sparkles aria-hidden className="size-3 text-brand-orange" />
        Claude criando o slide {n}
      </span>
    </div>
  )
}

function Spacer({ w }: { w: number }) {
  return <div aria-hidden className="hidden shrink-0 md:mx-[var(--shrink)] md:block" style={{ width: w }} />
}

function Hint({ k, t }: { k: string; t: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <kbd className="rounded-[4px] bg-accent-surface px-1.5 font-mono text-caption text-text-secondary-fg">{k}</kbd>
      {t}
    </span>
  )
}
