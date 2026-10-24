'use client'

import {
  CalendarClock,
  ChevronDown,
  CircleDashed,
  CloudAlert,
  CloudCheck,
  Copy,
  Ellipsis,
  ExternalLink,
  GitBranch,
  LoaderCircle,
  Lightbulb,
  Link2,
  Globe,
  Repeat2,
  RotateCw,
  Shapes,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Dialog } from 'radix-ui'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Alert,
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  FORMAT_ICONS,
  OriginBadge,
  OutlierBadge,
  PlatformIcon,
  Segmented,
  Skeleton,
  SourceBadge,
  Textarea,
  useToast,
} from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatRelative, fromSaoPauloLocal, toSaoPauloLocal } from '@/lib/format'
import { CARD_FORMATS, LABELS, originLabel, type CardFormat, type CardStatus, type PlatformName } from '@/lib/labels'
import { PLATFORMS } from '@/lib/platform'
import {
  CARD_STATUSES,
  emptyContent,
  hasContent,
  useCard,
  useCreateCard,
  useDeleteCard,
  useUpdateCard,
  type ApiCard,
  type CardContent,
  type CarouselContent,
  type DocumentContent,
  type ImageContent,
  type PipelineCardFull,
  type PublishablePost,
  type ReelContent,
  type TextContent,
} from '@/lib/queries/pipeline'
import { useResearchIdea } from '@/lib/queries/research'
import { useWorkspace } from '@/lib/workspace'
import { SourceLink } from '@/components/library/ResearchIdeaCard'
import { AdaptDialog } from './AdaptDialog'
import { MediaSection } from './MediaSection'
import { RenderSection, renderableCard } from './RenderSection'
import { useCarouselStyle } from '@/lib/queries/carousel'
import { PublishBlock } from './PublishBlock'
import type { CardMediaItem } from '@/lib/queries/card-media'
import { useNetworks } from '@/lib/queries/networks'
import { CarouselFields, DocumentFields } from './CarouselFields'
import { ImageFields } from './ImageFields'
import { TextFields } from './TextFields'
import { useCardSaver, type Draft, type SaveState } from './useCardSaver'
import { STATUS_DOT } from './Column'
import { CardResult } from './CardResult'
import { PublishedPostPicker, type LinkedPost } from './PublishedPostPicker'
import { ReelFields } from './ReelFields'
import { ResearchField } from './ResearchField'

/** O que abrir: um card existente (`cardId`) ou um novo (`null`, com a coluna de destino). */
export type EditorTarget = {
  session: number
  cardId: string | null
  status?: CardStatus
  /** Rede de um card novo (a do filtro global). */
  platform?: PlatformName
  openPicker?: boolean
}

/** Texto que "Abrir no seu assistente" copia. */
export const assistantPrompt = (cardId: string) => `Escreva o roteiro do card ${cardId} no autor.ai`

/** Editor do card (mapa §5.2) em painel lateral, com o quadro esmaecido atrás. */
export function CardEditor({
  target,
  onClose,
  onCreated,
  onOpenCard,
}: {
  target: EditorTarget
  onClose: () => void
  /** Abre outro card (um irmão) no lugar deste. */
  onOpenCard: (id: string) => void
  /** Card novo salvo pela primeira vez: a página leva o id para a URL. */
  onCreated: (id: string) => void
}) {
  const { companyId } = useWorkspace()
  const [cardId, setCardId] = useState(target.cardId)
  // Criado aqui: o rascunho já está na tela, não espera o card carregar.
  const [createdHere, setCreatedHere] = useState(false)
  const [version, setVersion] = useState(0)
  const card = useCard(companyId, cardId ?? '')
  const waiting = cardId !== null && !createdHere
  // Fechado (desmontado): o POST de um card novo que termina depois não reabre nada.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // O corpo decide se pode fechar (com alterações não salvas, pede confirmação).
  const closeHandler = useRef<(() => void) | null>(null)
  const requestClose = () => (closeHandler.current ? closeHandler.current() : onClose())

  let body: ReactNode
  if (waiting && card.isPending) body = <EditorLoading />
  else if (waiting && (card.isError || card.data === null)) body = <EditorMissing failed={card.isError} />
  else {
    body = (
      <EditorBody
        key={version}
        card={card.data ?? null}
        initialStatus={target.status}
        initialPlatform={target.platform}
        onOpenCard={onOpenCard}
        openPicker={target.openPicker}
        onClose={onClose}
        setCloseHandler={(fn) => {
          closeHandler.current = fn
        }}
        onCreated={(c) => {
          if (!mounted.current) return
          setCreatedHere(true)
          setCardId(c.id)
          onCreated(c.id)
        }}
        refetch={async () => (await card.refetch()).data ?? null}
        onReload={async () => {
          await card.refetch()
          setVersion((v) => v + 1)
        }}
      />
    )
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && requestClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-bg-deep/70" />
        <Dialog.Content
          aria-describedby={undefined}
          className={cn(
            'fixed inset-y-0 right-0 z-40 flex w-full flex-col bg-popover shadow-overlay outline-none',
            'md:w-190 md:max-w-[calc(100vw-48px)] md:border-l md:border-border-strong',
          )}
        >
          {body}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function EditorLoading() {
  return (
    <>
      <Dialog.Title className="sr-only">Carregando card</Dialog.Title>
      <div className="flex h-15 items-center border-b border-border px-6">
        <Skeleton className="h-4 w-48" />
      </div>
      <div className="flex flex-col gap-4 p-8" aria-busy>
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    </>
  )
}

function EditorMissing({ failed }: { failed: boolean }) {
  return (
    <>
      <div className="flex h-15 items-center justify-end border-b border-border px-4">
        <CloseButton />
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
        <Dialog.Title className="font-display text-h3 font-medium text-text-primary">
          {failed ? 'Não conseguimos abrir o card' : 'Card não encontrado'}
        </Dialog.Title>
        <p className="text-body text-text-secondary">
          {failed ? 'Tente de novo em instantes.' : 'Ele pode ter sido apagado.'}
        </p>
      </div>
    </>
  )
}

function CloseButton() {
  return (
    <Dialog.Close asChild>
      <Button variant="ghost" size="icon-sm" aria-label="Fechar">
        <X aria-hidden />
      </Button>
    </Dialog.Close>
  )
}

function linkedOf(card: PipelineCardFull | null): LinkedPost | null {
  const p = card?.publishedPost
  return p ? { id: p.id, caption: p.caption, views: p.views, thumbnail_url: p.thumbnail_url } : null
}

function EditorBody({
  card,
  initialStatus,
  initialPlatform,
  onOpenCard,
  openPicker,
  onClose,
  setCloseHandler,
  onCreated,
  refetch,
  onReload,
}: {
  /** O card como está no banco; `null` para um card novo ainda não carregado. */
  card: PipelineCardFull | null
  initialStatus?: CardStatus
  initialPlatform?: PlatformName
  onOpenCard: (id: string) => void
  openPicker?: boolean
  onClose: () => void
  /** Registra quem decide o fechamento (Esc, X, clique fora). */
  setCloseHandler: (fn: (() => void) | null) => void
  onCreated: (card: ApiCard) => void
  refetch: () => Promise<PipelineCardFull | null>
  onReload: () => Promise<void>
}) {
  const { toast } = useToast()
  const router = useRouter()
  const { companyId } = useWorkspace()
  const networks = useNetworks(companyId)
  const carouselStyle = useCarouselStyle(companyId)
  const [mediaItems, setMediaItems] = useState<CardMediaItem[]>([])
  const create = useCreateCard()
  const update = useUpdateCard()
  const del = useDeleteCard()

  const [savedId, setSavedId] = useState(card?.id ?? null)
  const [title, setTitle] = useState(card?.title ?? '')
  // A rede só se escolhe antes de salvar (depois, o card é dela).
  const [platform, setPlatform] = useState<PlatformName>(card?.platform ?? initialPlatform ?? 'instagram')
  const [format, setFormat] = useState<CardFormat>(card?.format ?? CARD_FORMATS[platform][0]!)
  const [status, setStatus] = useState<CardStatus>(card?.status ?? initialStatus ?? 'idea')
  const [plannedFor, setPlannedFor] = useState(() => toSaoPauloLocal(card?.planned_for ?? null))
  const [content, setContent] = useState<CardContent>(card?.content ?? emptyContent(format))
  const [research, setResearch] = useState(card?.research ?? '')
  const [linked, setLinked] = useState<LinkedPost | null>(() => linkedOf(card))
  const [pickerOpen, setPickerOpen] = useState(Boolean(openPicker))
  const [confirmFormat, setConfirmFormat] = useState<CardFormat | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [adaptOpen, setAdaptOpen] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  // A versão do card que mudou por fora (para o aviso de conflito).
  const [conflict, setConflict] = useState<PipelineCardFull | null>(null)
  const [reloading, setReloading] = useState(false)
  // Rascunho atual para o saver (os handlers mudam antes do re-render).
  const draft = useRef<Draft>({ platform, title, format, status, content, research })
  // Status e post antes de ligar um post (volta se a api recusar).
  const beforeLink = useRef<{ status: CardStatus; linked: LinkedPost | null } | null>(null)

  const saver = useCardSaver(
    { id: card?.id ?? null, updatedAt: card?.updated_at ?? null },
    {
      create: (d) =>
        create.mutateAsync({
          platform: d.platform,
          title: d.title,
          format: d.format,
          status: d.status,
          content: d.content,
          ...(d.research.trim() ? { research: d.research } : {}),
        }),
      update: (v) => update.mutateAsync(v),
      getDraft: () => draft.current,
      onCreated: (c) => {
        setSavedId(c.id)
        onCreated(c)
      },
      onConflict: () => {
        void refetch().then((fresh) => setConflict(fresh ?? card))
      },
      onInvalidPost: () => {
        const prev = beforeLink.current
        if (prev) {
          setLinked(prev.linked)
          setStatus(prev.status)
          draft.current.status = prev.status
        }
        toast({ title: 'Não deu para vincular esse post', description: 'Escolha um post da sua conta.', tone: 'error' })
      },
    },
  )

  // Fechar com um salvamento que falhou pede confirmação; senão fecha e o pendente sai no unmount.
  useEffect(() => {
    setCloseHandler(() => (saver.state === 'error' ? setConfirmDiscard(true) : onClose()))
    return () => setCloseHandler(null)
  })

  function changeTitle(value: string) {
    setTitle(value)
    draft.current.title = value
    // Título vazio não vai para a api (o card precisa de um).
    if (value.trim()) saver.queue({ title: value.trim() })
  }

  function changeContent(patch: Partial<CardContent>) {
    const next = { ...draft.current.content, ...patch } as CardContent
    draft.current.content = next
    setContent(next)
    saver.queue({ content: next as unknown as Record<string, unknown> })
  }

  function changeResearch(value: string) {
    setResearch(value)
    draft.current.research = value
    saver.queue({ research: value })
  }

  function applyFormat(next: CardFormat) {
    const empty = emptyContent(next)
    draft.current.format = next
    draft.current.content = empty
    setFormat(next)
    setContent(empty)
    saver.queue({ format: next }, true)
  }

  // Card novo: trocar a rede troca os formatos; o conteúdo recomeça no primeiro formato dela.
  function changePlatform(next: PlatformName) {
    if (next === draft.current.platform || savedId) return
    const nextFormat = CARD_FORMATS[next][0]!
    const empty = emptyContent(nextFormat)
    draft.current.platform = next
    draft.current.format = nextFormat
    draft.current.content = empty
    setPlatform(next)
    setFormat(nextFormat)
    setContent(empty)
  }

  function changeFormat(next: CardFormat) {
    if (next === draft.current.format) return
    if (hasContent(draft.current.content)) setConfirmFormat(next)
    else applyFormat(next)
  }

  function changePlannedFor(local: string) {
    setPlannedFor(local)
    saver.queue({ plannedFor: local ? fromSaoPauloLocal(local) : null }, true)
  }

  function changeStatus(next: CardStatus) {
    if (next === draft.current.status) return
    // Publicado precisa do post: abre o seletor em vez de mudar.
    if (next === 'published' && !linked && savedId) return setPickerOpen(true)
    setStatus(next)
    draft.current.status = next
    saver.queue({ status: next }, true)
  }

  function selectPost(p: PublishablePost) {
    beforeLink.current = { status: draft.current.status, linked }
    setLinked({ id: p.id, caption: p.caption, views: p.views, thumbnail_url: p.thumbnail_url })
    setStatus('published')
    draft.current.status = 'published'
    setPickerOpen(false)
    saver.queue({ publishedPostId: p.id }, true)
  }

  function unlinkPost() {
    setLinked(null)
    setPickerOpen(false)
    saver.queue({ publishedPostId: null }, true)
  }

  async function copyPrompt() {
    if (!savedId) return
    try {
      await navigator.clipboard.writeText(assistantPrompt(savedId))
      toast({ title: 'Copiado', description: 'Cole no seu assistente. Ainda não conectou? Veja em Conectar assistente.', tone: 'success' })
    } catch {
      toast({ title: 'Não deu para copiar', tone: 'error' })
    }
  }

  function remove() {
    if (!savedId) return
    saver.stop()
    del.mutate(
      { id: savedId },
      {
        onSuccess: () => {
          setConfirmDelete(false)
          toast({ title: 'Card apagado', tone: 'success' })
          onClose()
        },
        onError: () => {
          setConfirmDelete(false)
          toast({ title: 'Não deu para apagar o card', description: 'Tente de novo em instantes.', tone: 'error' })
        },
      },
    )
  }

  const FormatIcon = FORMAT_ICONS[format]
  const otherFormat = confirmFormat ? LABELS.cardFormat[confirmFormat] : ''
  const editedText = saver.savedAt
    ? `Editado por você ${formatRelative(saver.savedAt)}`
    : card
      ? `Atualizado ${formatRelative(card.updated_at)}`
      : ''

  return (
    <>
      <Dialog.Title className="sr-only">{title.trim() || 'Novo card'}</Dialog.Title>
      <header className="flex h-15 shrink-0 items-center gap-3 border-b border-border pr-4 pl-6">
        <FormatIcon aria-hidden className="size-4 shrink-0 text-text-secondary" />
        <nav aria-label="Caminho" className="flex min-w-0 items-center gap-2 text-body text-text-secondary">
          <span className="max-sm:hidden">Pipeline</span>
          <span aria-hidden className="max-sm:hidden">
            /
          </span>
          <span className="truncate">{LABELS.cardStatus[status]}</span>
          <span aria-hidden>/</span>
          <span className="font-medium text-text-primary">{savedId ? 'Card' : 'Novo card'}</span>
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <SaveIndicator state={saver.state} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Mais ações" disabled={!savedId}>
                <Ellipsis aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56">
              <DropdownMenuItem icon={Copy} onSelect={() => void copyPrompt()}>
                Abrir no seu assistente
              </DropdownMenuItem>
              <DropdownMenuItem icon={Repeat2} onSelect={() => setAdaptOpen(true)}>
                Adaptar para outra rede
              </DropdownMenuItem>
              <DropdownMenuItem icon={Sparkles} onSelect={() => router.push('/conexoes/assistente')}>
                Conectar assistente
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem icon={Trash2} destructive onSelect={() => setConfirmDelete(true)}>
                Apagar card
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <CloseButton />
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto px-4 py-6 md:px-8">
        {conflict && (
          <Alert
            tone="warning"
            title={`Este card foi alterado em outro lugar ${formatRelative(conflict.updated_at)}`}
            description={
              <div className="flex flex-col items-start gap-3">
                <p>
                  Recarregue para ver a versão mais recente antes de continuar editando. Suas alterações não salvas serão
                  descartadas.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  icon={RotateCw}
                  loading={reloading}
                  onClick={() => {
                    setReloading(true)
                    void onReload()
                  }}
                >
                  Recarregar
                </Button>
              </div>
            }
          />
        )}

        {card && (card.parentCard || card.childrenCount > 0) && (
          <div className="-mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-text-secondary">
            {card.parentCard && (
              <button
                type="button"
                onClick={() => onOpenCard(card.parentCard!.id)}
                className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-xs outline-none hover:text-text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              >
                <GitBranch aria-hidden className="size-3.5 shrink-0" />
                <span className="truncate">{`Variação de: ${card.parentCard.title}`}</span>
              </button>
            )}
            {card.childrenCount > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <GitBranch aria-hidden className="size-3.5 shrink-0" />
                {card.childrenCount === 1 ? '1 variação' : `${card.childrenCount} variações`}
              </span>
            )}
          </div>
        )}

        <div className="flex flex-col gap-2">
          <label htmlFor="card-title" className="text-overline font-medium tracking-[0.8px] text-text-secondary uppercase">
            Título
          </label>
          <textarea
            id="card-title"
            rows={1}
            value={title}
            placeholder="Título do card"
            autoFocus={!card}
            onChange={(e) => changeTitle(e.target.value.replace(/\n/g, ' '))}
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            className="field-sizing-content w-full resize-none bg-transparent font-display text-[26px] leading-8 font-medium tracking-[-0.5px] text-text-primary outline-none placeholder:text-text-tertiary"
          />
        </div>

        <dl className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-x-4 gap-y-3 md:grid-cols-[140px_minmax(0,1fr)]">
          <PropLabel icon={Globe}>Rede</PropLabel>
          <dd className="min-w-0">
            {savedId ? (
              <span className="inline-flex items-center gap-2 text-body font-medium text-text-primary">
                <PlatformIcon platform={platform} className="size-4 text-text-secondary" />
                {LABELS.platform[platform]}
              </span>
            ) : (
              <Segmented
                label="Rede"
                value={platform}
                onValueChange={changePlatform}
                options={PLATFORMS.map((p) => ({ value: p, label: LABELS.platform[p] }))}
              />
            )}
          </dd>

          <PropLabel icon={Shapes}>Formato</PropLabel>
          <dd className="min-w-0">
            <Segmented
              label="Formato"
              value={format}
              onValueChange={changeFormat}
              options={CARD_FORMATS[platform].map((f) => ({ value: f, label: LABELS.cardFormat[f], icon: FORMAT_ICONS[f] }))}
            />
          </dd>

          <PropLabel icon={CircleDashed}>Status</PropLabel>
          <dd className="min-w-0">
            <StatusMenu value={status} onChange={changeStatus} />
          </dd>

          <PropLabel icon={Lightbulb}>Fonte da ideia</PropLabel>
          <dd className="flex min-w-0 flex-wrap items-center gap-2">
            {card ? <SourceDetails card={card} /> : <SourceBadge sourceType="free" label={LABELS.cardSource.free} />}
          </dd>

          <PropLabel icon={Sparkles}>Criado por</PropLabel>
          <dd className="flex min-w-0 flex-wrap items-center gap-2">
            <OriginBadge origin={card?.origin ?? 'web'} originDetail={card?.origin_detail ?? null} />
            <span className="text-caption text-text-tertiary">
              {card
                ? `criado por ${originLabel(card.origin, card.origin_detail)} · ${formatRelative(card.created_at)}`
                : 'ainda não salvo'}
            </span>
          </dd>

          {card && card.siblings.length > 0 && (
            <>
              <PropLabel icon={Repeat2}>Também em</PropLabel>
              <dd className="flex min-w-0 flex-wrap items-center gap-2">
                {card.siblings.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onOpenCard(s.id)}
                    className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-pill border border-border px-2.5 py-1 text-sm text-text-primary outline-none hover:border-border-strong focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <PlatformIcon platform={s.platform} className="size-3.5 shrink-0 text-text-secondary" />
                    <span className="truncate">{`${LABELS.platform[s.platform]} · ${LABELS.cardStatus[s.status]}`}</span>
                  </button>
                ))}
              </dd>
            </>
          )}

          <PropLabel icon={CalendarClock}>Publicar em</PropLabel>
          <dd className="flex min-w-0 items-center gap-2">
            <input
              type="datetime-local"
              aria-label="Publicar em"
              value={plannedFor}
              disabled={!savedId || Boolean(conflict)}
              onChange={(e) => changePlannedFor(e.target.value)}
              className="h-9 rounded-md border border-input-border bg-input px-2 text-body text-text-primary outline-none focus-visible:border-ring disabled:opacity-50"
            />
            {plannedFor && savedId && (
              <button
                type="button"
                onClick={() => changePlannedFor('')}
                className="cursor-pointer text-caption text-text-secondary underline-offset-2 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              >
                Tirar do calendário
              </button>
            )}
          </dd>

          {card?.publishedPost && linked?.id === card.publishedPost.id && (
            <>
              <PropLabel icon={TrendingUp}>Resultado</PropLabel>
              <dd className="min-w-0">
                <CardResult post={card.publishedPost} />
              </dd>
            </>
          )}

          <PropLabel icon={Link2}>Post publicado</PropLabel>
          <dd className="flex min-w-0 flex-col items-start gap-1">
            <PublishedPostPicker
              cardId={savedId}
              platform={platform}
              since={card?.created_at ?? ''}
              linked={linked}
              open={pickerOpen && Boolean(savedId)}
              onOpenChange={setPickerOpen}
              onSelect={selectPost}
              onUnlink={unlinkPost}
              disabled={!savedId || Boolean(conflict)}
            />
            {!savedId && <span className="text-caption text-text-tertiary">Dê um título para salvar o card.</span>}
          </dd>
        </dl>

        {savedId && card && (
          <PublishBlock
            companyId={companyId}
            card={{ ...card, content }}
            media={mediaItems}
            connection={networks.data?.connections.find((c) => c.platform === card.platform) ?? null}
            onChanged={onReload}
          />
        )}

        <hr className="border-border" />

        <ResearchField value={research} onChange={changeResearch} />

        {format === 'reel' && <ReelFields content={content as ReelContent} onChange={changeContent} />}
        {format === 'video' && <ReelFields content={content as ReelContent} onChange={changeContent} title="Conteúdo do Vídeo" />}
        {format === 'carousel' && (
          <CarouselFields content={content as CarouselContent} onChange={changeContent}>
            <Textarea
              label="Legenda"
              placeholder="O texto do post, pronto para colar ao publicar"
              value={(content as CarouselContent).caption ?? ''}
              onChange={(e) => changeContent({ caption: e.target.value })}
              rows={3}
            />
          </CarouselFields>
        )}
        {format === 'document' && <DocumentFields content={content as DocumentContent} onChange={changeContent} />}
        {renderableCard(platform, format) && (
          <RenderSection
            companyId={companyId}
            cardId={savedId}
            platform={platform}
            format={format}
            content={{
              slides: (content as CarouselContent).slides ?? [],
              cta: (content as CarouselContent).cta ?? null,
            }}
            publishStatus={card?.publish_status}
            style={carouselStyle.data}
          />
        )}
        {format === 'text' && <TextFields content={content as TextContent} onChange={changeContent} />}
        {format === 'image' && <ImageFields content={content as ImageContent} onChange={changeContent} />}

        {savedId && (
          <MediaSection
            companyId={companyId}
            cardId={savedId}
            platform={platform}
            format={format}
            locked={card?.publish_status === 'publishing' || card?.publish_status === 'published'}
            onChange={setMediaItems}
          />
        )}
      </div>

      <footer className="flex h-16 shrink-0 items-center gap-3 border-t border-border bg-surface px-4 md:px-6">
        <Button
          variant="ghost"
          icon={Trash2}
          disabled={!savedId}
          onClick={() => setConfirmDelete(true)}
          className="text-error hover:bg-error-muted hover:text-error"
        >
          Apagar
        </Button>
        <span className="ml-auto truncate text-caption text-text-tertiary max-sm:hidden">{editedText}</span>
        <Button variant="outline" icon={Copy} disabled={!savedId} onClick={() => void copyPrompt()} className="max-sm:ml-auto">
          Abrir no seu assistente
        </Button>
      </footer>

      {savedId && (
        <AdaptDialog
          key={savedId}
          card={{ id: savedId, platform }}
          open={adaptOpen}
          onOpenChange={setAdaptOpen}
          onAdapted={(created) => {
            toast({ title: `Card criado no ${LABELS.platform[created.platform]}`, tone: 'success' })
            onOpenCard(created.id)
          }}
        />
      )}
      <ConfirmDialog
        open={confirmFormat !== null}
        onOpenChange={(open) => !open && setConfirmFormat(null)}
        title={`Trocar para ${otherFormat}?`}
        description={`O conteúdo do ${LABELS.cardFormat[format]} será descartado: um card tem o conteúdo de um formato só.`}
        confirmLabel="Trocar formato"
        destructive
        onConfirm={() => {
          if (confirmFormat) applyFormat(confirmFormat)
          setConfirmFormat(null)
        }}
      />
      <ConfirmDialog
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        title="Descartar alterações não salvas?"
        description="Não conseguimos salvar suas últimas alterações. Se fechar agora, elas se perdem."
        confirmLabel="Descartar e fechar"
        cancelLabel="Continuar editando"
        destructive
        onConfirm={() => {
          saver.stop()
          setConfirmDiscard(false)
          onClose()
        }}
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Apagar card?"
        description={`"${title.trim() || 'Card sem título'}" sai da pipeline. Não é possível desfazer.`}
        confirmLabel="Apagar card"
        confirmIcon={Trash2}
        destructive
        loading={del.isPending}
        onConfirm={remove}
      />
    </>
  )
}

function PropLabel({ icon: Icon, children }: { icon: typeof Shapes; children: ReactNode }) {
  return (
    <dt className="flex min-w-0 items-center gap-2 text-body text-text-secondary">
      <Icon aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">{children}</span>
    </dt>
  )
}

function SaveIndicator({ state }: { state: SaveState }) {
  if (state === 'idle') return null
  const saving = state === 'pending' || state === 'saving'
  const failed = state === 'error' || state === 'conflict'
  const Icon = saving ? LoaderCircle : failed ? CloudAlert : CloudCheck
  return (
    <span
      role="status"
      className={cn(
        'mr-2 inline-flex items-center gap-1.5 text-caption whitespace-nowrap',
        saving ? 'text-text-secondary' : failed ? 'text-warning' : 'text-text-secondary',
      )}
    >
      <Icon aria-hidden className={cn('size-3.5', saving && 'animate-spin', !saving && !failed && 'text-success')} />
      {saving ? 'Salvando…' : failed ? 'Não salvo' : 'Salvo'}
    </span>
  )
}

function StatusMenu({ value, onChange }: { value: CardStatus; onChange: (s: CardStatus) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Status: ${LABELS.cardStatus[value]}`}
          className="inline-flex h-9 max-w-full cursor-pointer items-center gap-2 rounded-sm border border-border-strong px-3 text-body font-medium text-text-primary outline-none hover:bg-accent-surface focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span aria-hidden className={cn('size-2 shrink-0 rounded-full', STATUS_DOT[value])} />
          <span className="truncate">{LABELS.cardStatus[value]}</span>
          <ChevronDown aria-hidden className="size-3.5 shrink-0 text-text-secondary" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as CardStatus)}>
          {CARD_STATUSES.map((s) => (
            <DropdownMenuRadioItem key={s} value={s}>
              <span className="inline-flex items-center gap-2.5">
                <span aria-hidden className={cn('size-2 rounded-full', STATUS_DOT[s])} />
                {LABELS.cardStatus[s]}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A ideia da pesquisa do dia que originou o card: título, porquê, ângulo e os links das fontes. */
function ResearchIdeaSource({ ideaId }: { ideaId: string }) {
  const { companyId } = useWorkspace()
  const idea = useResearchIdea(companyId, ideaId).data
  if (!idea) return null
  return (
    <div className="flex basis-full flex-col gap-2 rounded-md border border-border bg-muted p-3">
      <span className="text-sm font-medium text-text-primary">{idea.title}</span>
      <dl className="grid gap-2 text-sm leading-normal md:grid-cols-2 md:gap-4">
        <div className="flex flex-col gap-0.5">
          <dt className="text-caption font-medium text-text-tertiary">Por que é um vídeo</dt>
          <dd className="text-text-secondary">{idea.why}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-caption font-medium text-text-tertiary">Ângulo sugerido</dt>
          <dd className="text-text-secondary">{idea.angle}</dd>
        </div>
      </dl>
      {idea.sources.length > 0 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {idea.sources.map((s, i) => (
            <SourceLink key={`${s.url}-${i}`} source={s} />
          ))}
        </div>
      )}
    </div>
  )
}

/** Selo da fonte + link para o post de origem (com capa e outlier), a ideia da pesquisa ou o Reddit. */
function SourceDetails({ card }: { card: PipelineCardFull }) {
  const post = card.sourcePost
  const reddit = card.sourceReddit
  return (
    <>
      <SourceBadge sourceType={card.source_type} label={card.sourceLabel} />
      {post && (
        <>
          <Link
            href={`/biblioteca/post/${post.id}`}
            className="inline-flex min-w-0 items-center gap-2 rounded-xs text-sm text-text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            {post.thumbnail_url && (
              // eslint-disable-next-line @next/next/no-img-element -- capa externa (CDN do Instagram), sem otimização do Next.
              <img
                src={post.thumbnail_url}
                alt=""
                referrerPolicy="no-referrer"
                loading="lazy"
                onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
                className="h-6 w-5 shrink-0 rounded-xs bg-accent-surface object-cover"
              />
            )}
            Ver post de origem
          </Link>
          <OutlierBadge tier={post.outlier_tier ?? 'none'} score={post.outlier_score} size="sm" />
        </>
      )}
      {card.source_research_idea_id && <ResearchIdeaSource ideaId={card.source_research_idea_id} />}
      {reddit?.url && (
        <a
          href={reddit.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-xs text-sm text-text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          Ver no Reddit
          <ExternalLink aria-hidden className="size-3.5 text-text-secondary" />
        </a>
      )}
    </>
  )
}
