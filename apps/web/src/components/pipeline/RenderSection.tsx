'use client'

import { renderStale, type ResolvedTemplate } from '@repo/render/hash'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Download, FileText, Images } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Alert, Badge, Button, ConfirmDialog, Modal, useToast } from '@/components/ui'
import type { CardFormat, PlatformName } from '@/lib/labels'
import { renderApi, type RenderApi } from '@/lib/queries/carousel'

const WARNING_PT: Record<string, string> = {
  title_truncated: 'título cortado',
  body_truncated: 'texto cortado',
  cta_truncated: 'CTA cortado',
  unsupported_chars: 'caracteres removidos (a fonte não desenha)',
}
const ERROR_PT: Record<string, string> = {
  invalid_content: 'O card ficou sem slides ou mudou de formato.',
  conflict: 'A publicação do card começou antes de as imagens ficarem prontas.',
  not_configured: 'A geração de imagens não está configurada neste servidor.',
}

export const renderableCard = (platform: PlatformName, format: CardFormat) =>
  (platform === 'instagram' && format === 'carousel') || (platform === 'linkedin' && format === 'document')

function Thumb({ path, index, api, onOpen }: { path: string; index: number; api: RenderApi; onOpen: () => void }) {
  const url = useQuery({ queryKey: ['render-thumb', path], queryFn: () => api.signedUrl(path), staleTime: 300_000 })
  return (
    <div className="flex flex-col gap-1">
      <button type="button" onClick={onOpen} className="aspect-[4/5] overflow-hidden rounded-md border border-border bg-muted">
        {url.data && <img src={url.data} alt={`Slide ${index + 1}`} className="size-full object-cover" />}
      </button>
      <DownloadLink api={api} path={path} name={`slide-${String(index + 1).padStart(2, '0')}.jpg`} label={`Baixar slide ${index + 1}`} />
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
 * gera os slides no template do card (`render_carousel`), mostra o andamento, as
 * miniaturas, os avisos de corte e se ficaram desatualizadas.
 */
export function RenderSection({
  companyId,
  cardId,
  content,
  publishStatus,
  template,
  templateId,
  templateExplicit = false,
  templateCreatedAt,
  templateUpdatedAt,
  stale: staleOverride,
  onWarningClick,
  api = renderApi,
}: {
  companyId: string
  cardId: string | null
  platform: PlatformName
  format: CardFormat
  content: { slides: { title: string; body: string }[]; cta: string | null }
  publishStatus: string | null | undefined
  /** Template do card, já resolvido (o mesmo que o worker vai usar). */
  template: ResolvedTemplate | undefined
  /** Id do template do card, já resolvido. */
  templateId?: string
  /** O card tem template escolhido (`carousel_template_id`), não o padrão. */
  templateExplicit?: boolean
  /** Quando o template do card nasceu e mudou (ISO): render legado fica desatualizado se ele mudou depois. */
  templateCreatedAt?: string
  templateUpdatedAt?: string
  /** Desatualizadas, já calculado fora (formato único, `deckStale`): vence o cálculo por template. */
  stale?: boolean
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
  const stale =
    staleOverride !== undefined
      ? Boolean(render) && staleOverride
      : render && template && templateId
      ? renderStale({
          contentHash: render.content_hash,
          renderTemplateId: render.template_id,
          renderStored: { base: render.template, style: render.style },
          cardTemplateId: templateId,
          cardTemplateExplicit: templateExplicit,
          cardLook: template,
          slides: content.slides,
          cta: content.cta,
          renderCreatedAt: render.created_at,
          ...(templateCreatedAt ? { cardTemplateCreatedAt: templateCreatedAt } : {}),
          ...(templateUpdatedAt ? { cardTemplateUpdatedAt: templateUpdatedAt } : {}),
        })
      : false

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
  const onGenerate = () => (s && s.manualCount > 0 ? setConfirm(true) : void start(false))
  const paths = render?.slide_paths ?? []

  return (
    <section aria-label="Imagens" className="flex flex-col gap-3 border-t border-border pt-5">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="flex items-center gap-2 text-body font-medium text-text-primary">
          <Images aria-hidden className="size-4" />
          Imagens
        </h3>
        {stale && (
          <Badge tone="warning" size="sm">
            Desatualizadas: o texto mudou depois de gerar
          </Badge>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" loading={starting} disabled={Boolean(why) || Boolean(active) || starting} onClick={onGenerate}>
          {active ? `Gerando ${job!.progress}/${job!.total ?? content.slides.length}…` : render ? 'Gerar de novo' : 'Gerar imagens'}
        </Button>
      </div>
      {why && <p className="text-caption text-text-tertiary">{why}</p>}
      {failed && <Alert tone="error" title="A geração falhou" description={ERROR_PT[failed.error ?? ''] ?? 'Tente de novo em instantes.'} />}
      {render && render.warnings.length > 0 && (
        <ul className="flex flex-col gap-1">
          {render.warnings.map((w) => (
            <li key={`${w.slide}-${w.code}`} className="text-caption text-warning">
              <button
                type="button"
                className="underline"
                onClick={() =>
                  onWarningClick
                    ? onWarningClick(w.slide)
                    : (document.querySelector(`[aria-label="Texto do slide ${w.slide}"]`) as HTMLElement | null)?.focus()
                }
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
