'use client'

import { deckStale, type CarouselDesign } from '@repo/render/hash'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Download, FileText } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Alert, Badge, Button, ConfirmDialog, Modal, useToast } from '@/components/ui'
import type { CardFormat, PlatformName } from '@/lib/labels'
import { renderApi, type RenderApi } from '@/lib/queries/carousel'

const WARNING_PT: Record<string, string> = {
  title_truncated: 'título cortado',
  body_truncated: 'texto cortado',
  cta_truncated: 'CTA cortado',
  unsupported_chars: 'caracteres removidos (a fonte não desenha)',
  photo_missing: 'a foto não carregou e o slide saiu sem foto',
}
const ERROR_PT: Record<string, string> = {
  invalid_content: 'O card ficou sem slides ou mudou de formato.',
  conflict: 'A publicação do card começou antes de as imagens ficarem prontas.',
  not_configured: 'A geração de imagens não está configurada neste servidor.',
}

export const renderableCard = (platform: PlatformName, format: CardFormat) =>
  (platform === 'instagram' && format === 'carousel') || (platform === 'linkedin' && format === 'document')

const slideName = (i: number) => `slide-${String(i + 1).padStart(2, '0')}.jpg`

function Thumb({ path, index, api, onOpen }: { path: string; index: number; api: RenderApi; onOpen: () => void }) {
  const url = useQuery({ queryKey: ['render-thumb', path], queryFn: () => api.signedUrl(path), staleTime: 300_000 })
  return (
    <div className="flex flex-col gap-1">
      <button type="button" onClick={onOpen} className="aspect-[4/5] overflow-hidden rounded-md border border-border bg-muted">
        {url.data && <img src={url.data} alt={`Slide ${index + 1}`} className="size-full object-cover" />}
      </button>
      <DownloadLink api={api} path={path} name={slideName(index)} label={`Baixar slide ${index + 1}`} />
    </div>
  )
}

function DownloadLink({ api, path, name, label, children }: { api: RenderApi; path: string; name: string; label: string; children?: React.ReactNode }) {
  const url = useQuery({ queryKey: ['render-download', path], queryFn: () => api.signedUrl(path, name), staleTime: 300_000 })
  return (
    <a
      href={url.data ?? undefined}
      download={name}
      aria-label={label}
      className="inline-flex items-center gap-1 text-caption text-text-secondary hover:text-text-primary"
    >
      <Download aria-hidden className="size-3.5" />
      {children ?? 'Baixar'}
    </a>
  )
}

/**
 * Seção "Imagens" do editor de carrossel (Instagram e documento do LinkedIn):
 * gera os slides no visual efetivo do card (`render_carousel`), mostra o andamento,
 * as miniaturas, os avisos de corte e se ficaram desatualizadas (`deckStale`).
 */
export function RenderSection({
  companyId,
  cardId,
  content,
  publishStatus,
  design,
  onWarningClick,
  api = renderApi,
}: {
  companyId: string
  cardId: string | null
  platform: PlatformName
  format: CardFormat
  content: { slides: { title: string; body: string; photo_id?: string | null }[]; cta: string | null }
  publishStatus: string | null | undefined
  /** Visual efetivo do card (padrão ← marca ← card): o mesmo que o worker vai usar. */
  design: CarouselDesign
  /** Clique no aviso de corte de um slide (1 = primeiro). */
  onWarningClick?: (slide: number) => void
  api?: RenderApi
}) {
  const qc = useQueryClient()
  const { toast } = useToast()
  const key = ['card-render', companyId, cardId] as const
  const state = useQuery({ queryKey: key, queryFn: () => api.load(companyId, cardId!), enabled: Boolean(cardId) })
  const [confirm, setConfirm] = useState(false)
  const [starting, setStarting] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [viewer, setViewer] = useState<number | null>(null)

  useEffect(() => {
    if (!cardId || !api.subscribe) return
    return api.subscribe(companyId, () => {
      void qc.invalidateQueries({ queryKey: key })
      void qc.invalidateQueries({ queryKey: ['card-media', companyId, cardId] })
    })
  }, [companyId, cardId]) // eslint-disable-line react-hooks/exhaustive-deps

  const s = state.data
  const render = s?.render ?? null
  const job = s?.job ?? null
  const active = job && (job.status === 'queued' || job.status === 'running')
  const failed = job?.status === 'failed' && (!render || job.created_at > render.created_at) ? job : null
  const hasSlides = content.slides.some((x) => x.title.trim() || x.body.trim())
  const locked = publishStatus === 'scheduled' || publishStatus === 'publishing' || publishStatus === 'published'
  const why = !cardId
    ? 'Salve o card para gerar as imagens.'
    : !hasSlides
      ? 'Escreva ao menos um slide para gerar as imagens.'
      : locked
        ? 'A publicação está agendada ou em andamento: cancele para gerar de novo.'
        : null
  // Render sem `design` (de antes do formato único) é sempre desatualizado.
  const stale = render
    ? deckStale({ contentHash: render.content_hash, renderDesign: render.design ?? null, current: { design, slides: content.slides, cta: content.cta } })
    : false

  const paths = render?.slide_paths ?? []

  async function start(replace: boolean) {
    if (!cardId) return
    setStarting(true)
    try {
      await api.start(companyId, cardId, { replace })
      await qc.invalidateQueries({ queryKey: key })
    } catch {
      toast({ title: 'Não deu para gerar as imagens', description: 'Tente de novo em instantes.', tone: 'error' })
    } finally {
      setStarting(false)
      setConfirm(false)
    }
  }
  // Um <a download> por imagem, em sequência (o navegador pode pedir para liberar vários downloads).
  async function downloadAll() {
    setDownloading(true)
    try {
      for (const [i, path] of paths.entries()) {
        const url = await api.signedUrl(path, slideName(i))
        if (!url) throw new Error('sem url')
        const a = document.createElement('a')
        a.href = url
        a.download = slideName(i)
        a.click()
        await new Promise((r) => setTimeout(r, 250))
      }
    } catch {
      toast({ title: 'Não deu para baixar as imagens', description: 'Tente de novo em instantes.', tone: 'error' })
    } finally {
      setDownloading(false)
    }
  }
  const onGenerate = () => (s && s.manualCount > 0 ? setConfirm(true) : void start(false))

  return (
    <section aria-label="Imagens" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-caption text-text-secondary">
          {active
            ? `Gerando ${job!.progress}/${job!.total ?? content.slides.length}…`
            : paths.length > 0
              ? `${paths.length} ${paths.length === 1 ? 'imagem' : 'imagens'}`
              : 'Nenhuma imagem gerada ainda'}
        </p>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={paths.length > 0 ? 'secondary' : 'primary'}
            loading={starting}
            disabled={Boolean(why) || Boolean(active) || starting}
            onClick={onGenerate}
          >
            {render ? 'Gerar de novo' : 'Gerar imagens'}
          </Button>
          {paths.length > 0 && (
            <Button size="sm" loading={downloading} disabled={Boolean(active) || downloading} onClick={() => void downloadAll()}>
              <Download aria-hidden />
              Baixar todas
            </Button>
          )}
        </div>
      </div>
      {stale && (
        <Badge tone="warning" size="sm" className="self-start">
          Desatualizadas: o texto ou o visual mudou depois de gerar
        </Badge>
      )}
      {why && <p className="text-caption text-text-tertiary">{why}</p>}
      {failed && <Alert tone="error" title="A geração falhou" description={ERROR_PT[failed.error ?? ''] ?? 'Tente de novo em instantes.'} />}
      {render && render.warnings.length > 0 && (
        <ul className="flex flex-col gap-1">
          {render.warnings.map((w) => (
            <li key={`${w.slide}-${w.code}`} className="text-caption text-warning">
              <button
                type="button"
                className="underline"
                onClick={() => onWarningClick?.(w.slide)}
              >
                Slide {w.slide}
              </button>
              : {WARNING_PT[w.code] ?? w.code}
            </li>
          ))}
        </ul>
      )}
      {paths.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {paths.map((p, i) => (
            <Thumb key={p} path={p} index={i} api={api} onOpen={() => setViewer(i)} />
          ))}
        </div>
      )}
      {s?.pdfPath && (
        <DownloadLink api={api} path={s.pdfPath} name="documento.pdf" label="Baixar PDF">
          <FileText aria-hidden className="size-3.5" />
          Baixar PDF
        </DownloadLink>
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Substituir as imagens?"
        description={`Isto substitui as ${s?.manualCount ?? 0} imagens do card.`}
        confirmLabel="Gerar e substituir"
        loading={starting}
        onConfirm={() => void start(true)}
      />
      <Modal open={viewer !== null} onOpenChange={(o) => !o && setViewer(null)} title={viewer === null ? '' : `Slide ${viewer + 1} de ${paths.length}`}>
        {viewer !== null && (
          <div className="flex items-center gap-2">
            <Button size="icon-sm" variant="ghost" aria-label="Slide anterior" disabled={viewer === 0} onClick={() => setViewer(viewer - 1)}>
              <ChevronLeft aria-hidden />
            </Button>
            <div className="min-w-0 flex-1">
              <Thumb path={paths[viewer]!} index={viewer} api={api} onOpen={() => {}} />
            </div>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Próximo slide"
              disabled={viewer === paths.length - 1}
              onClick={() => setViewer(viewer + 1)}
            >
              <ChevronRight aria-hidden />
            </Button>
          </div>
        )}
      </Modal>
    </section>
  )
}
