'use client'

import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Clock, Eye, Heart, LoaderCircle, LayoutTemplate, PencilLine } from 'lucide-react'
import Link from 'next/link'
import { useId, type KeyboardEvent, type ReactNode } from 'react'
import { Badge, Button, FORMAT_ICONS, Metric, OriginBadge, OutlierBadge, PlatformIcon, SourceBadge } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatRelative, toSaoPauloLocal } from '@/lib/format'
import { LABELS, type CardStatus } from '@/lib/labels'
import { cardResultOf, staleDays } from '@/lib/pipeline'
import type { PipelineCardItem, Sibling } from '@/lib/queries/pipeline'
import { MoveToMenu } from './MoveToMenu'

/** "criado há 2 h" (nunca editado) · "atualizado há 20 min" · "publicado há 2 d" (com post ligado) · "para 27/10 18:00" (no calendário). */
export function cardDateText(card: PipelineCardItem): string {
  if (card.status === 'published' && card.publishedPost?.posted_at) {
    return `publicado ${formatRelative(card.publishedPost.posted_at)}`
  }
  if (card.status !== 'published' && card.planned_for) {
    const local = toSaoPauloLocal(card.planned_for)
    return `para ${local.slice(8, 10)}/${local.slice(5, 7)} ${local.slice(11, 16)}`
  }
  const edited = Date.parse(card.updated_at) - Date.parse(card.created_at) >= 60_000
  return edited ? `atualizado ${formatRelative(card.updated_at)}` : `criado ${formatRelative(card.created_at)}`
}

/** D: selo da publicação pela API oficial (agendado, publicando, falhou, publicado na rede). */
export function PublishBadge({ card }: { card: PipelineCardItem }) {
  const st = card.publish_status
  if (st === 'scheduled' && card.planned_for) {
    const local = toSaoPauloLocal(card.planned_for)
    return (
      <span className="inline-flex items-center gap-1 text-caption text-text-secondary">
        <Clock aria-hidden className="size-3.5" />
        Agendado {local.slice(8, 10)}/{local.slice(5, 7)} {local.slice(11, 16)}
      </span>
    )
  }
  if (st === 'publishing') {
    return (
      <span className="inline-flex items-center gap-1 text-caption text-text-secondary">
        <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
        Publicando…
      </span>
    )
  }
  if (st === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 text-caption text-error" title={card.publish_error ?? undefined}>
        <span aria-hidden className="size-2 rounded-full bg-error" />
        Falhou
      </span>
    )
  }
  if (st === 'published') {
    return (
      <span className="inline-flex items-center gap-1 text-caption text-text-secondary" title={`Publicado no ${LABELS.platform[card.platform]} pelo artify`}>
        <PlatformIcon platform={card.platform} className="size-3.5" />
        Publicado pelo artify
      </span>
    )
  }
  return null
}

/** "também no LinkedIn · Roteiro": o card irmão em outra rede; clicar abre o irmão. */
function SiblingChips({ siblings, onOpen }: { siblings: Sibling[]; onOpen: (id: string) => void }) {
  return (
    <div className="flex w-full flex-wrap gap-1.5">
      {siblings.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onOpen(s.id)
          }}
          // Enter/Espaço no chip não abrem nem pegam o card que o contém.
          onKeyDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-pill border border-border px-2 py-0.5 text-caption text-text-secondary outline-none hover:border-border-strong hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
        >
          <PlatformIcon platform={s.platform} className="size-3 shrink-0" />
          <span className="truncate">{`também no ${LABELS.platform[s.platform]} · ${LABELS.cardStatus[s.status]}`}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * Conteúdo visual do card (também usado no card que flutua durante o arraste). `showPlatform` põe o
 * ícone da rede (em "Todas"); `onOpenSibling` liga os chips dos irmãos.
 */
export function PipelineCardBody({
  card,
  titleId,
  showPlatform = false,
  onOpenSibling,
  action,
}: {
  card: PipelineCardItem
  titleId?: string
  showPlatform?: boolean
  onOpenSibling?: (id: string) => void
  /** Ação no canto do título (o "Mover para…" do quadro). */
  action?: ReactNode
}) {
  const Icon = FORMAT_ICONS[card.format]
  const now = new Date()
  const stale = staleDays(card, now)
  const result = card.status === 'published' && card.publishedPost ? cardResultOf(card.publishedPost, now) : null
  return (
    <>
      <div className="flex w-full items-start gap-2">
        <span className="grid size-6.5 shrink-0 place-items-center rounded-xs bg-accent-surface">
          <Icon aria-hidden className="size-3.25 text-text-primary" />
        </span>
        <h3 id={titleId} className="line-clamp-3 min-w-0 flex-1 pt-0.5 text-body font-medium text-text-primary">
          {card.title}
        </h3>
        {showPlatform && (
          <span className="mt-1 shrink-0" title={LABELS.platform[card.platform]}>
            <PlatformIcon platform={card.platform} className="size-3.5 text-text-secondary" />
          </span>
        )}
        {action}
      </div>
      {/* Uma linha só, como no design: a fonte encurta com reticências, a origem fica inteira. */}
      <div className="flex w-full min-w-0 items-center gap-1.5">
        <SourceBadge sourceType={card.source_type} label={card.sourceLabel} />
        <OriginBadge origin={card.origin} originDetail={card.origin_detail} />
      </div>
      {onOpenSibling && card.siblings.length > 0 && <SiblingChips siblings={card.siblings} onOpen={onOpenSibling} />}
      {card.publish_status && card.publish_status !== 'none' && <PublishBadge card={card} />}
      <div className="flex w-full items-center justify-between gap-2 text-caption text-text-tertiary">
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span>{cardDateText(card)}</span>
          {stale !== null && (
            <span title={`Sem edição há ${stale} dias`}>
              <Badge size="sm" dot={false}>
                <Clock aria-hidden className="size-3" />
                {`parado há ${stale} d`}
              </Badge>
            </span>
          )}
        </span>
        {result && (
          <span className="inline-flex items-center gap-1.5">
            <OutlierBadge tier={result.tier} score={result.score} metric={result.metric} size="sm" compact />
            {result.maturing && <span>medindo</span>}
            {result.metric === 'engagement' ? (
              <span className="inline-flex items-center gap-1 font-medium text-text-primary" aria-label="Engajamento">
                <Heart aria-hidden className="size-3.5 text-text-secondary" />
                <Metric value={result.value} metric="likes" nullHint="Não disponível" />
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-medium text-text-primary" aria-label="Views">
                <Eye aria-hidden className="size-3.5 text-text-secondary" />
                <Metric value={result.value} metric="views" />
              </span>
            )}
          </span>
        )}
      </div>
    </>
  )
}

/** Editor do conteúdo por formato: carrossel e documento abrem o editor de slides; o de reel vem depois. */
export function cardEditorHref(card: Pick<PipelineCardItem, 'id' | 'format'> & { has_canvas?: boolean }): string | null {
  if (card.has_canvas) return null // carrossel do Canva: edita no app de desktop
  return card.format === 'carousel' || card.format === 'document' ? `/carrosseis/${card.id}` : null
}

/** "Abrir editor" de ponta a ponta no rodapé do card: não abre o painel nem pega o card para arrastar. */
function EditorButton({ href }: { href: string }) {
  const stop = (e: { stopPropagation(): void }) => e.stopPropagation()
  return (
    <Button variant="secondary" size="sm" className="w-full" asChild>
      <Link href={href} onClick={stop} onKeyDown={stop} onPointerDown={stop}>
        <PencilLine aria-hidden />
        Abrir editor
      </Link>
    </Button>
  )
}

export const cardBoxClass =
  'flex w-full flex-col gap-3 rounded-md border border-border bg-surface p-3.5 text-left outline-none'

/** Card arrastável do quadro: clique ou Enter abre o editor; Espaço pega para arrastar (teclado). */
export function PipelineCard({
  card,
  onOpen,
  onMoveTo,
  showPlatform,
}: {
  card: PipelineCardItem
  onOpen: (id: string) => void
  /** "Mover para…" sem arrastar. */
  onMoveTo?: (id: string, status: CardStatus) => void
  showPlatform?: boolean
}) {
  const titleId = useId()
  const editorHref = cardEditorHref(card)
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: card.id })
  // O papel "button" do dnd-kit esconderia o título (heading) dos leitores de tela: fica o <li>.
  const a11y = { ...attributes, role: undefined, 'aria-pressed': undefined }
  const onKeyDown = (e: KeyboardEvent<HTMLLIElement>) => {
    listeners?.onKeyDown?.(e)
    if (e.key === 'Enter' && !e.defaultPrevented) onOpen(card.id)
  }
  return (
    <li
      ref={setNodeRef}
      {...a11y}
      {...listeners}
      onKeyDown={onKeyDown}
      onClick={() => onOpen(card.id)}
      aria-labelledby={titleId}
      aria-roledescription="card arrastável"
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        cardBoxClass,
        'cursor-pointer touch-manipulation transition-[border-color,box-shadow,background-color] duration-200 hover:border-border-strong hover:bg-muted/40 hover:shadow-raised',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        isDragging && 'opacity-40',
      )}
    >
      <PipelineCardBody
        card={card}
        titleId={titleId}
        showPlatform={showPlatform}
        onOpenSibling={onOpen}
        action={onMoveTo && <MoveToMenu current={card.status} title={card.title} onSelect={(s) => onMoveTo(card.id, s)} />}
      />
      {editorHref && <EditorButton href={editorHref} />}
      {card.has_canvas && (
        <p className="flex items-center justify-center gap-1.5 rounded-md border border-border px-2 py-1.5 text-caption text-text-secondary">
          <LayoutTemplate aria-hidden className="size-3.5" />
          No Canva do app artify
        </p>
      )}
    </li>
  )
}
