'use client'

import { ArrowLeft, Cloud, CloudAlert, Download, History, LoaderCircle, MessageSquareText, Palette } from 'lucide-react'
import Link from 'next/link'
import { STATUS_DOT } from '@/components/pipeline/Column'
import { PlatformIcon, Tooltip } from '@/components/ui'
import { cn } from '@/lib/cn'
import { LABELS, type CardStatus, type PlatformName } from '@/lib/labels'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'
export type ImagesState = 'none' | 'fresh' | 'stale' | 'running'

const SAVE_TEXT: Record<SaveState, string> = { idle: 'Salvo', saving: 'Salvando…', saved: 'Salvo', error: 'Não salvou' }

const iconBtn =
  'grid size-8.5 shrink-0 cursor-pointer place-items-center rounded-pill text-text-secondary hover:bg-accent-surface hover:text-text-primary outline-none focus-visible:outline-2 focus-visible:outline-ring'

/**
 * Barra do editor: voltar e título; à direita, ícone da rede e bolinha do status (dica com o status,
 * leva à pipeline) | "Salvo", "Claude editando" (só com o Claude ao vivo), Atividade, Legenda, Visual e "Baixar imagens".
 */
export function TopBar({
  cardId,
  title,
  platform,
  status,
  save,
  claudeEditing = false,
  images,
  visualOpen = false,
  onActivity,
  onCaption,
  onVisual,
  onImages,
}: {
  cardId: string
  title: string
  platform: PlatformName
  status: CardStatus
  save: SaveState
  /** O Claude está escrevendo agora: "Editando" ao lado do "Salvo". */
  claudeEditing?: boolean
  images: ImagesState
  /** Painel Visual aberto. */
  visualOpen?: boolean
  onActivity(): void
  onCaption(): void
  onVisual(): void
  onImages(): void
}) {
  const SaveIcon = save === 'saving' ? LoaderCircle : save === 'error' ? CloudAlert : Cloud
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-bg px-2 md:h-15 md:px-4">
      <div className="flex min-w-0 items-center gap-1 md:gap-2">
        <Link href={`/pipeline?card=${cardId}`} aria-label="Voltar para a pipeline" className={iconBtn}>
          <ArrowLeft aria-hidden className="size-4.5" />
        </Link>
        <h1 className="truncate text-body font-medium text-text-primary">{title}</h1>
      </div>

      <div className="flex shrink-0 items-center gap-1 md:gap-2">
        <Tooltip side="bottom" content={`${LABELS.platform[platform]} · ${LABELS.cardStatus[status]}`}>
          <Link
            href={`/pipeline?card=${cardId}`}
            aria-label={`${LABELS.platform[platform]} · ${LABELS.cardStatus[status]} · abrir na pipeline`}
            className="hidden h-7 shrink-0 items-center gap-2 rounded-pill px-2 text-text-secondary hover:bg-accent-surface hover:text-text-primary md:inline-flex"
          >
            <PlatformIcon platform={platform} className="size-3.5" />
            <span aria-hidden className={cn('size-2 rounded-full', STATUS_DOT[status])} />
          </Link>
        </Tooltip>
        <span aria-hidden className="mx-1 hidden h-5 w-px bg-border md:block" />
        <span role="status" className={cn('hidden items-center gap-1.5 px-2 text-caption md:inline-flex', save === 'error' ? 'text-error' : 'text-text-tertiary')}>
          <SaveIcon aria-hidden className={cn('size-3.5', save === 'saving' && 'animate-spin')} />
          {SAVE_TEXT[save]}
        </span>
        {claudeEditing && <ClaudeEditing />}
        <button type="button" aria-label="Atividade" title="Atividade" onClick={onActivity} className={iconBtn}>
          <History aria-hidden className="size-4.5" />
        </button>
        <button type="button" aria-label="Legenda" title="Legenda" onClick={onCaption} className={cn(iconBtn, 'hidden md:grid')}>
          <MessageSquareText aria-hidden className="size-4.5" />
        </button>
        <span aria-hidden className="mx-1 hidden h-5 w-px bg-border md:block" />
        <button
          type="button"
          onClick={onVisual}
          aria-expanded={visualOpen}
          className={cn(
            'hidden h-8.5 cursor-pointer items-center gap-2 rounded-pill border px-4 text-body font-medium md:inline-flex',
            visualOpen ? 'border-brand bg-accent-surface text-text-primary' : 'border-border-strong text-text-primary hover:bg-accent-surface',
          )}
        >
          <Palette aria-hidden className="size-4" />
          Visual
        </button>
        <button
          type="button"
          onClick={onImages}
          className="hidden h-8.5 cursor-pointer items-center gap-2 rounded-pill bg-primary px-4.5 text-body font-medium text-primary-foreground hover:bg-primary/85 md:inline-flex"
        >
          {images === 'running' ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : <Download aria-hidden className="size-4" />}
          Baixar imagens
        </button>
      </div>
    </header>
  )
}

// Espiral de Arquimedes (2 voltas) no viewBox 24×24, do centro para fora.
const SPIRAL = Array.from({ length: 61 }, (_, i) => {
  const t = (i / 60) * 4 * Math.PI
  const r = (t / (4 * Math.PI)) * 10
  return `${i ? 'L' : 'M'}${(12 + r * Math.cos(t)).toFixed(2)} ${(12 + r * Math.sin(t)).toFixed(2)}`
}).join(' ')

/** "Claude editando": espiral girando e texto no degradê do laranja da marca para o violeta. */
export function ClaudeEditing() {
  return (
    <span role="status" className="inline-flex items-center gap-1.5 px-1 text-caption font-medium">
      <svg aria-hidden viewBox="0 0 24 24" className="size-4 animate-[spin_2.4s_linear_infinite]">
        <defs>
          <linearGradient id="claude-editing" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ea643c" />
            <stop offset="1" stopColor="#a78bfa" />
          </linearGradient>
        </defs>
        <path d={SPIRAL} fill="none" stroke="url(#claude-editing)" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
      <span className="hidden bg-linear-to-r from-brand to-[#a78bfa] bg-clip-text text-transparent md:inline">Claude editando</span>
    </span>
  )
}
