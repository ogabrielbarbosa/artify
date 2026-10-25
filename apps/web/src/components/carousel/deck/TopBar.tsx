'use client'

import { ArrowLeft, ArrowUpRight, Cloud, CloudAlert, Eye, History, Images, LoaderCircle, MessageSquareText } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { PlatformIcon } from '@/components/ui'
import { cn } from '@/lib/cn'
import { LABELS, type CardStatus, type PlatformName } from '@/lib/labels'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'
export type ImagesState = 'none' | 'fresh' | 'stale' | 'running'

const SAVE_TEXT: Record<SaveState, string> = { idle: 'Salvo', saving: 'Salvando…', saved: 'Salvo', error: 'Não salvou' }
const IMAGES: Record<Exclude<ImagesState, 'none'>, { text: string; box: string; dot: string }> = {
  stale: { text: 'Imagens desatualizadas', box: 'bg-warning-muted text-warning', dot: 'bg-warning' },
  fresh: { text: 'Imagens prontas', box: 'bg-success-muted text-success', dot: 'bg-success' },
  running: { text: 'Gerando imagens…', box: 'bg-info-muted text-info', dot: 'bg-info' },
}

const iconBtn =
  'grid size-8.5 shrink-0 cursor-pointer place-items-center rounded-pill text-text-secondary hover:bg-accent-surface hover:text-text-primary outline-none focus-visible:outline-2 focus-visible:outline-ring'

/**
 * Barra do editor: voltar, título, rede, status, Pipeline, "Salvo", presença do Claude,
 * Atividade, Legenda, "Ver como vai sair" e as imagens. No celular, título e meta numa coluna.
 */
export function TopBar({
  cardId,
  title,
  platform,
  status,
  save,
  presence,
  images,
  onActivity,
  onCaption,
  onSeeExport,
  onImages,
}: {
  cardId: string
  title: string
  platform: PlatformName
  status: CardStatus
  save: SaveState
  /** Presença do Claude ("Claude editou há 3 min"); o ao vivo troca. */
  presence?: ReactNode
  images: ImagesState
  onActivity(): void
  onCaption(): void
  onSeeExport(): void
  onImages(): void
}) {
  const SaveIcon = save === 'saving' ? LoaderCircle : save === 'error' ? CloudAlert : Cloud
  const img = images === 'none' ? null : IMAGES[images]
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-bg px-2 md:h-15 md:px-4">
      <div className="flex min-w-0 items-center gap-1 md:gap-3">
        <Link href="/carrosseis" aria-label="Voltar para Carrosséis" className={iconBtn}>
          <ArrowLeft aria-hidden className="size-4.5" />
        </Link>
        <div className="flex min-w-0 flex-col md:flex-row md:items-center md:gap-2">
          <h1 className="truncate text-body font-medium text-text-primary">{title}</h1>
          <p className="truncate text-micro text-text-tertiary md:hidden">
            {LABELS.platform[platform]} · {LABELS.cardStatus[status]} · {SAVE_TEXT[save]}
          </p>
          <span className="hidden h-6 shrink-0 items-center gap-1.5 rounded-pill bg-accent-surface px-2.25 text-caption font-medium text-text-secondary-fg md:inline-flex">
            <PlatformIcon platform={platform} className="size-3.5" />
            {LABELS.platform[platform]}
          </span>
          <span className="hidden h-6 shrink-0 items-center gap-1.5 rounded-pill bg-info-muted px-2.5 text-caption font-medium text-info md:inline-flex">
            <span aria-hidden className="size-1.5 rounded-full bg-info" />
            {LABELS.cardStatus[status]}
          </span>
          <Link
            href={`/pipeline?card=${cardId}`}
            className="hidden shrink-0 items-center gap-1 px-1 text-caption text-text-secondary hover:text-text-primary md:inline-flex"
          >
            Pipeline
            <ArrowUpRight aria-hidden className="size-3.5" />
          </Link>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 md:gap-2">
        <span role="status" className={cn('hidden items-center gap-1.5 px-2 text-caption md:inline-flex', save === 'error' ? 'text-error' : 'text-text-tertiary')}>
          <SaveIcon aria-hidden className={cn('size-3.5', save === 'saving' && 'animate-spin')} />
          {SAVE_TEXT[save]}
        </span>
        {presence}
        <button type="button" aria-label="Atividade" title="Atividade" onClick={onActivity} className={iconBtn}>
          <History aria-hidden className="size-4.5" />
        </button>
        <button type="button" aria-label="Legenda" title="Legenda" onClick={onCaption} className={cn(iconBtn, 'hidden md:grid')}>
          <MessageSquareText aria-hidden className="size-4.5" />
        </button>
        <button type="button" aria-label="Ver como vai sair" title="Ver como vai sair" onClick={onSeeExport} className={cn(iconBtn, 'hidden md:grid')}>
          <Eye aria-hidden className="size-4.5" />
        </button>
        <span aria-hidden className="mx-1 hidden h-5 w-px bg-border md:block" />
        {img && (
          <button
            type="button"
            onClick={onImages}
            className={cn('hidden h-6 cursor-pointer items-center gap-1.5 rounded-pill px-2.5 text-caption font-medium md:inline-flex', img.box)}
          >
            <span aria-hidden className={cn('size-1.5 rounded-full', img.dot)} />
            {img.text}
          </button>
        )}
        <button
          type="button"
          onClick={onImages}
          className="hidden h-8.5 cursor-pointer items-center gap-2 rounded-pill bg-primary px-4.5 text-body font-medium text-primary-foreground hover:bg-primary/85 md:inline-flex"
        >
          <Images aria-hidden className="size-4" />
          Gerar imagens
        </button>
      </div>
    </header>
  )
}
