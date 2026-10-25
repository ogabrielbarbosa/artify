'use client'

import { Plus, Sparkles, SquareKanban } from 'lucide-react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useState } from 'react'
import { Board } from '@/components/pipeline/Board'
import { CardEditor, type EditorTarget } from '@/components/pipeline/CardEditor'
import { PipelineFilters, formatsFor } from '@/components/pipeline/PipelineFilters'
import { WeekQuota } from '@/components/pipeline/WeekQuota'
import { PageHeader } from '@/components/shell/PageHeader'
import { PlatformSelect } from '@/components/shell/PlatformSelect'
import { Button, EmptyState, Skeleton } from '@/components/ui'
import type { CardStatus } from '@/lib/labels'
import { CARD_STATUSES, usePipeline, type PipelineFilters as Filters } from '@/lib/queries/pipeline'
import { useWorkspace } from '@/lib/workspace'
import { readPlatform, withPlatform } from '@/lib/platform'

/** Pipeline (mapa §5): quadro kanban e editor do card em painel lateral (`?card=<id>` ou `?card=novo`). */
export default function PipelinePage() {
  return (
    // useSearchParams numa página estática pede um limite de Suspense.
    <Suspense fallback={null}>
      <Pipeline />
    </Suspense>
  )
}

const NEW = 'novo'

/** Cada abertura do editor é uma sessão nova (o `key` remonta o rascunho). */
let sessionSeq = 0

function Pipeline() {
  const router = useRouter()
  const params = useSearchParams()
  const urlCard = params.get('card')
  const platform = readPlatform(params)
  const { companyId } = useWorkspace()
  const [filters, setFilters] = useState<Filters>({})
  // O formato escolhido em outra rede deixa de valer ao trocar de rede.
  const format = filters.format && formatsFor(platform).includes(filters.format) ? filters.format : undefined
  const board = usePipeline(companyId, { ...filters, format, platform })

  const targetFor = (card: string | null, extra: Partial<EditorTarget> = {}): EditorTarget | null => {
    if (!card) return null
    sessionSeq += 1
    return { session: sessionSeq, cardId: card === NEW ? null : card, ...(card === NEW && platform ? { platform } : {}), ...extra }
  }
  const [editor, setEditor] = useState<EditorTarget | null>(() => targetFor(urlCard))

  // A URL mudou (voltar do navegador, link da Biblioteca, ou o nosso próprio replace chegando):
  // o editor segue quando ela aponta para outro card. Abrir/fechar daqui muda o estado na hora
  // e a URL depois, então só a mudança da URL conta, não a diferença entre os dois.
  const [seenUrl, setSeenUrl] = useState(urlCard)
  if (seenUrl !== urlCard) {
    setSeenUrl(urlCard)
    const same = editor && (editor.cardId ?? NEW) === urlCard
    if (!same) setEditor(targetFor(urlCard))
  }

  function open(card: string, extra: Partial<EditorTarget> = {}) {
    setEditor(targetFor(card, extra))
    router.replace(withPlatform(`/pipeline?card=${encodeURIComponent(card)}`, platform), { scroll: false })
  }
  function close() {
    setEditor(null)
    router.replace(withPlatform('/pipeline', platform), { scroll: false })
  }

  const columns = board.data
  const total = columns ? CARD_STATUSES.reduce((n, s) => n + columns[s].length, 0) : null
  const filtered = Boolean(format || filters.sourceType || filters.origin || filters.publishStatus)

  return (
    <>
      <PageHeader
        title="Pipeline"
        actions={
          <>
            <WeekQuota companyId={companyId} />
            <PlatformSelect />
            <Button icon={Plus} onClick={() => open(NEW)}>
              Novo card
            </Button>
          </>
        }
      />
      <div className="flex flex-col gap-5 px-4 pt-5 pb-8 md:px-8">
        {total === 0 && !filtered ? (
          <EmptyState
            icon={SquareKanban}
            title="Crie seu primeiro card ou peça ideias ao seu assistente"
            description="Os cards guardam ideias, roteiros de Reel e carrosséis até a publicação."
            action={
              <>
                <Button variant="secondary" asChild>
                  <Link href="/conexoes/assistente">
                    <Sparkles aria-hidden />
                    Conectar assistente
                  </Link>
                </Button>
                <Button icon={Plus} onClick={() => open(NEW)}>
                  Novo card
                </Button>
              </>
            }
          />
        ) : (
          <>
            <PipelineFilters value={{ ...filters, format }} platform={platform} total={total} onChange={setFilters} />
            {board.isError ? (
              <p className="text-body text-text-secondary">
                Não conseguimos carregar a pipeline.{' '}
                <button type="button" onClick={() => void board.refetch()} className="cursor-pointer underline">
                  Tentar de novo
                </button>
              </p>
            ) : columns ? (
              <Board
                columns={columns}
                onOpen={(id) => open(id)}
                onNew={(status: CardStatus) => open(NEW, { status })}
                onNeedsPublishedPost={(id) => open(id, { openPicker: true })}
                showPlatform={!platform}
              />
            ) : (
              <BoardSkeleton />
            )}
          </>
        )}
      </div>
      {editor && (
        <CardEditor
          key={editor.session}
          target={editor}
          onClose={close}
          onOpenCard={(id) => open(id)}
          onCreated={(id) => {
            // Mesmo editor (mesma sessão), agora com o id na URL.
            setEditor((e) => (e ? { ...e, cardId: id } : e))
            router.replace(withPlatform(`/pipeline?card=${encodeURIComponent(id)}`, platform), { scroll: false })
          }}
        />
      )}
    </>
  )
}

function BoardSkeleton() {
  return (
    <div className="flex gap-4 overflow-hidden" aria-busy>
      {CARD_STATUSES.map((s) => (
        <div key={s} className="flex w-[85vw] max-w-85 shrink-0 flex-col gap-2.5 rounded-lg border border-border bg-surface-subtle p-2.5 md:w-68">
          <Skeleton className="h-6 w-28" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      ))}
    </div>
  )
}
