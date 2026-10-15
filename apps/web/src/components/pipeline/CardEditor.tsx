'use client'

import {
  ChevronDown,
  CircleDashed,
  CloudAlert,
  CloudCheck,
  Copy,
  Ellipsis,
  ExternalLink,
  LoaderCircle,
  Lightbulb,
  Link2,
  RotateCw,
  Shapes,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import Link from 'next/link'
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
  Segmented,
  Skeleton,
  SourceBadge,
  useToast,
} from '@/components/ui'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/cn'
import { formatRelative } from '@/lib/format'
import { LABELS, originLabel, type CardFormat, type CardStatus } from '@/lib/labels'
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
  type CardPatch,
  type CarouselContent,
  type PipelineCardFull,
  type PublishablePost,
  type ReelContent,
} from '@/lib/queries/pipeline'
import { useWorkspace } from '@/lib/workspace'
import { CarouselFields } from './CarouselFields'
import { STATUS_DOT } from './Column'
import { PublishedPostPicker, type LinkedPost } from './PublishedPostPicker'
import { ReelFields } from './ReelFields'

/** O que abrir: um card existente (`cardId`) ou um novo (`null`, com a coluna de destino). */
export type EditorTarget = { session: number; cardId: string | null; status?: CardStatus; openPicker?: boolean }

const SAVE_DEBOUNCE_MS = 800

/** Texto que "Abrir no seu assistente" copia. */
export const assistantPrompt = (cardId: string) => `Escreva o roteiro do card ${cardId} no autor.ai`

/** Editor do card (mapa §5.2) em painel lateral, com o quadro esmaecido atrás. */
export function CardEditor({
  target,
  onClose,
  onCreated,
}: {
  target: EditorTarget
  onClose: () => void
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

  let body: ReactNode
  if (waiting && card.isPending) body = <EditorLoading />
  else if (waiting && (card.isError || card.data === null)) body = <EditorMissing failed={card.isError} />
  else {
    body = (
      <EditorBody
        key={version}
        card={card.data ?? null}
        initialStatus={target.status}
        openPicker={target.openPicker}
        onClose={onClose}
        onCreated={(c) => {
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
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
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

type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'conflict'
type Patch = Omit<CardPatch, 'expectedUpdatedAt'>
type Draft = { title: string; format: CardFormat; status: CardStatus; content: CardContent }

const isEmpty = (p: Patch) => Object.keys(p).length === 0

/** Junta patches na ordem: o mais novo vence; trocar o formato descarta o conteúdo do formato antigo. */
function merge(older: Patch, newer: Patch): Patch {
  const base = { ...older }
  if (newer.format !== undefined) delete base.content
  return { ...base, ...newer }
}

type SaverDeps = {
  create: (input: Draft & { title: string }) => Promise<ApiCard>
  update: (v: { id: string; patch: CardPatch }) => Promise<ApiCard>
  getDraft: () => Draft
  onCreated: (card: ApiCard) => void
  onConflict: () => void
  onInvalidPost: () => void
}

/**
 * Salvamento automático: junta as edições e manda um PATCH depois de 800 ms parados (ou na hora,
 * para formato/status/post), sempre com o `updated_at` conhecido em `expectedUpdatedAt`. Um PATCH
 * por vez; o que chega no meio vai no seguinte. Em `409 conflict` para de salvar de vez (até
 * recarregar, que remonta o editor). Card novo: o primeiro salvamento (com título) é o POST.
 */
function useCardSaver(init: { id: string | null; updatedAt: string | null }, deps: SaverDeps) {
  const [state, setState] = useState<SaveState>(init.id ? 'saved' : 'idle')
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const depsRef = useRef(deps)
  useEffect(() => {
    depsRef.current = deps
  })

  const [saver] = useState(() => {
    const s = {
      id: init.id,
      updatedAt: init.updatedAt,
      pending: {} as Patch,
      timer: undefined as ReturnType<typeof setTimeout> | undefined,
      busy: false,
      stopped: false,
    }

    function settle() {
      s.busy = false
      if (s.stopped) return
      if (!isEmpty(s.pending)) void run()
      else setState('saved')
    }

    async function run(): Promise<void> {
      clearTimeout(s.timer)
      s.timer = undefined
      if (s.busy || s.stopped) return
      const d = depsRef.current

      if (!s.id) {
        const draft = d.getDraft()
        s.pending = {}
        // Sem título o card não existe ainda.
        if (!draft.title.trim()) return setState('idle')
        s.busy = true
        setState('saving')
        try {
          const card = await d.create({ ...draft, title: draft.title.trim() })
          s.id = card.id
          s.updatedAt = card.updatedAt
          setSavedAt(new Date())
          d.onCreated(card)
        } catch {
          s.busy = false
          return setState('error')
        }
        return settle()
      }

      if (isEmpty(s.pending)) return setState('saved')
      const sent = s.pending
      s.pending = {}
      s.busy = true
      setState('saving')
      try {
        const card = await d.update({ id: s.id, patch: { ...sent, expectedUpdatedAt: s.updatedAt ?? undefined } })
        s.updatedAt = card.updatedAt
        setSavedAt(new Date())
      } catch (err) {
        if (err instanceof ApiError && err.code === 'conflict') {
          s.busy = false
          s.stopped = true
          s.pending = {}
          setState('conflict')
          d.onConflict()
          return
        }
        if (err instanceof ApiError && err.code === 'invalid_post') {
          // O post recusado sai; o resto do que ia junto segue.
          const rest = { ...sent }
          delete rest.publishedPostId
          s.pending = merge(rest, s.pending)
          d.onInvalidPost()
          return settle()
        }
        // Falha passageira: guarda o que não foi e tenta de novo na próxima edição.
        s.pending = merge(sent, s.pending)
        s.busy = false
        return setState('error')
      }
      settle()
    }

    return {
      queue(patch: Patch, immediate = false) {
        if (s.stopped) return
        s.pending = merge(s.pending, patch)
        setState('pending')
        clearTimeout(s.timer)
        if (immediate) void run()
        else s.timer = setTimeout(() => void run(), SAVE_DEBOUNCE_MS)
      },
      /** Fechar o editor não perde o que estava esperando o debounce. */
      flushNow() {
        if (s.timer !== undefined) void run()
      },
      /** Apagou o card: nada mais sai. */
      stop() {
        clearTimeout(s.timer)
        s.stopped = true
      },
    }
  })

  useEffect(() => () => saver.flushNow(), [saver])
  return { state, savedAt, queue: saver.queue, stop: saver.stop }
}

function linkedOf(card: PipelineCardFull | null): LinkedPost | null {
  const p = card?.publishedPost
  return p ? { id: p.id, caption: p.caption, views: p.views, thumbnail_url: p.thumbnail_url } : null
}

function EditorBody({
  card,
  initialStatus,
  openPicker,
  onClose,
  onCreated,
  refetch,
  onReload,
}: {
  /** O card como está no banco; `null` para um card novo ainda não carregado. */
  card: PipelineCardFull | null
  initialStatus?: CardStatus
  openPicker?: boolean
  onClose: () => void
  onCreated: (card: ApiCard) => void
  refetch: () => Promise<PipelineCardFull | null>
  onReload: () => Promise<void>
}) {
  const { toast } = useToast()
  const create = useCreateCard()
  const update = useUpdateCard()
  const del = useDeleteCard()

  const [savedId, setSavedId] = useState(card?.id ?? null)
  const [title, setTitle] = useState(card?.title ?? '')
  const [format, setFormat] = useState<CardFormat>(card?.format ?? 'reel')
  const [status, setStatus] = useState<CardStatus>(card?.status ?? initialStatus ?? 'idea')
  const [content, setContent] = useState<CardContent>(card?.content ?? emptyContent('reel'))
  const [linked, setLinked] = useState<LinkedPost | null>(() => linkedOf(card))
  const [pickerOpen, setPickerOpen] = useState(Boolean(openPicker))
  const [confirmFormat, setConfirmFormat] = useState<CardFormat | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  // A versão do card que mudou por fora (para o aviso de conflito).
  const [conflict, setConflict] = useState<PipelineCardFull | null>(null)
  const [reloading, setReloading] = useState(false)
  // Rascunho atual para o saver (os handlers mudam antes do re-render).
  const draft = useRef<Draft>({ title, format, status, content })
  // Status e post antes de ligar um post (volta se a api recusar).
  const beforeLink = useRef<{ status: CardStatus; linked: LinkedPost | null } | null>(null)

  const saver = useCardSaver(
    { id: card?.id ?? null, updatedAt: card?.updated_at ?? null },
    {
      create: (d) => create.mutateAsync({ title: d.title, format: d.format, status: d.status, content: d.content }),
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

  function changeTitle(value: string) {
    setTitle(value)
    draft.current.title = value
    // Título vazio não vai para a api (o card precisa de um).
    if (value.trim()) saver.queue({ title: value.trim() })
  }

  function changeContent(patch: Partial<ReelContent> | Partial<CarouselContent>) {
    const next = { ...draft.current.content, ...patch } as CardContent
    draft.current.content = next
    setContent(next)
    saver.queue({ content: next as unknown as Record<string, unknown> })
  }

  function applyFormat(next: CardFormat) {
    const empty = emptyContent(next)
    draft.current.format = next
    draft.current.content = empty
    setFormat(next)
    setContent(empty)
    saver.queue({ format: next }, true)
  }

  function changeFormat(next: CardFormat) {
    if (next === draft.current.format) return
    if (hasContent(draft.current.content)) setConfirmFormat(next)
    else applyFormat(next)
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
      toast({ title: 'Copiado', description: 'Cole no seu assistente.', tone: 'success' })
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
            title={`Este card foi alterado por ${originLabel(conflict.origin, conflict.origin_detail)} ${formatRelative(conflict.updated_at)}`}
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
          <PropLabel icon={Shapes}>Formato</PropLabel>
          <dd className="min-w-0">
            <Segmented
              label="Formato"
              value={format}
              onValueChange={changeFormat}
              options={[
                { value: 'reel', label: LABELS.cardFormat.reel, icon: FORMAT_ICONS.reel },
                { value: 'carousel', label: LABELS.cardFormat.carousel, icon: FORMAT_ICONS.carousel },
              ]}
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

          <PropLabel icon={Link2}>Post publicado</PropLabel>
          <dd className="flex min-w-0 flex-col items-start gap-1">
            <PublishedPostPicker
              cardId={savedId}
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

        <hr className="border-border" />

        {format === 'reel' ? (
          <ReelFields content={content as ReelContent} onChange={changeContent} />
        ) : (
          <CarouselFields content={content as CarouselContent} onChange={changeContent} />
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

/** Selo da fonte + link para o post de origem (com capa e outlier) ou para o Reddit. */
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
