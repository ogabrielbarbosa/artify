'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity, ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { RenderSection } from '@/components/pipeline/RenderSection'
import { Alert, Badge, Button, ConfirmDialog, EmptyState, PlatformIcon, Skeleton, Tabs, TabsContent, TabsList, TabsTrigger, useToast } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { LABELS } from '@/lib/labels'
import { renderApi as defaultRenderApi, type RenderApi } from '@/lib/queries/carousel'
import {
  carouselEditorApi,
  resolvedOf,
  resolveTemplate,
  type ActivityRow,
  type CarouselEditorApi,
  type EditorCard,
  type EditorSlide,
} from '@/lib/queries/carousel-editor'
import type { PreviewRenderer } from '@/lib/render/preview'
import { useSlidePreviews } from '@/lib/render/useSlidePreviews'
import { useWorkspace } from '@/lib/workspace'
import { ActivityDrawer } from './ActivityDrawer'
import { AskAssistantBox } from './AskAssistantBox'
import { CarouselPanel } from './CarouselPanel'
import { SlidePanel } from './SlidePanel'
import { SlideStage } from './SlideStage'
import { SlideStrip } from './SlideStrip'
import { cardKey, useCarouselLive } from './useCarouselLive'

const SAVE_MS = 600
const LOCKED = new Set(['scheduled', 'publishing', 'published'])
type Draft = Partial<Pick<EditorSlide, 'title' | 'body'>>

/**
 * Editor de carrossel (H): slide a slide, prévia no navegador com o mesmo desenho
 * do worker e o que o assistente escreve pelo MCP aparecendo ao vivo. Cada slide
 * salva sozinho (`PATCH …/slides/:id`), sem travar o card inteiro.
 */
export function CarouselEditor({
  id,
  api = carouselEditorApi,
  renderer,
  renderApi = defaultRenderApi,
}: {
  id: string
  api?: CarouselEditorApi
  renderer?: PreviewRenderer
  renderApi?: RenderApi
}) {
  const { companyId, userId } = useWorkspace()
  const params = useSearchParams()
  const qc = useQueryClient()
  const { toast } = useToast()
  const key = cardKey(companyId, id)
  const card = useQuery({ queryKey: key, queryFn: () => api.loadCard(companyId, id) })
  const templates = useQuery({ queryKey: ['carousel-templates', companyId], queryFn: () => api.loadTemplates(companyId) })
  const platform = card.data?.platform
  const brand = useQuery({
    queryKey: ['carousel-brand', companyId, platform],
    queryFn: () => api.loadBrand(companyId, platform!),
    enabled: Boolean(platform),
    staleTime: 600_000,
  })

  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const draftsRef = useRef(drafts)
  useEffect(() => {
    draftsRef.current = drafts
  }, [drafts])
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const [conflicts, setConflicts] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState<string | null>(null)
  const [meta, setMeta] = useState<{ cta?: string; caption?: string }>({})
  const metaTimers = useRef(new Map<'cta' | 'caption', ReturnType<typeof setTimeout>>())
  const [removing, setRemoving] = useState<number | null>(null)
  const [feed, setFeed] = useState(false)

  const onRemote = (row: ActivityRow) => {
    if (row.slide_id && draftsRef.current[row.slide_id]) setConflicts((cur) => new Set(cur).add(row.slide_id!))
  }
  const live = useCarouselLive(api, companyId, id, userId, onRemote)

  // Card gravado por código antigo (slides sem id): grava os ids antes de editar.
  const fixing = useRef(false)
  useEffect(() => {
    if (!card.data?.missingIds || fixing.current) return
    fixing.current = true
    void api.patchCarousel(companyId, id, {}).then(() => qc.invalidateQueries({ queryKey: key }))
  }, [card.data?.missingIds]) // eslint-disable-line react-hooks/exhaustive-deps


  const data = card.data
  const slides: EditorSlide[] = (data?.slides ?? []).map((s) => ({ ...s, ...drafts[s.id] }))
  const current = slides.find((s) => s.id === selected) ?? slides[0]
  const index = current ? slides.indexOf(current) : 0
  const tpl = templates.data && data ? resolveTemplate(templates.data, data.templateId) : undefined
  const template = tpl ? resolvedOf(tpl) : undefined
  const cta = meta.cta ?? data?.cta ?? ''
  const caption = meta.caption ?? data?.caption ?? ''
  const previews = useSlidePreviews({ template, brand: brand.data, slides, cta: cta || null, ...(renderer ? { renderer } : {}) })
  const locked = data ? LOCKED.has(data.publishStatus) : false

  const refresh = () => qc.invalidateQueries({ queryKey: key })
  const fail = () => toast({ title: 'Não deu para salvar', description: 'Tente de novo em instantes.', tone: 'error' })

  function changeSlide(slideId: string, field: 'title' | 'body', value: string) {
    setDrafts((cur) => ({ ...cur, [slideId]: { ...cur[slideId], [field]: value } }))
    const t = timers.current.get(slideId)
    if (t) clearTimeout(t)
    timers.current.set(
      slideId,
      setTimeout(async () => {
        timers.current.delete(slideId)
        const sent = draftsRef.current[slideId]
        if (!sent) return
        try {
          await api.patchSlide(companyId, id, slideId, sent)
          await refresh()
          // Só sai do rascunho o que não mudou enquanto o PATCH ia.
          setDrafts((cur) => {
            const now = cur[slideId]
            if (!now) return cur
            const rest: Draft = { ...now }
            for (const k of Object.keys(sent) as (keyof Draft)[]) if (rest[k] === sent[k]) delete rest[k]
            const next = { ...cur }
            if (Object.keys(rest).length) next[slideId] = rest
            else delete next[slideId]
            return next
          })
          setConflicts((cur) => {
            const next = new Set(cur)
            next.delete(slideId)
            return next
          })
        } catch (err) {
          if (err instanceof ApiError && err.status === 404) {
            // O slide sumiu (ex.: o assistente regravou todos os slides com ids novos): o rascunho não tem onde cair.
            dropDraft(slideId)
            await refresh()
            toast({
              title: 'Os slides mudaram enquanto você editava',
              description: 'Recarreguei os slides; confira o que você estava escrevendo.',
              tone: 'info',
            })
          } else fail()
        }
      }, SAVE_MS),
    )
  }

  function dropDraft(slideId: string) {
    setDrafts((cur) => {
      const next = { ...cur }
      delete next[slideId]
      return next
    })
  }

  // Sair da página (fechar a aba, trocar de rota) antes dos 600 ms não perde o que foi digitado.
  const metaRef = useRef(meta)
  useEffect(() => {
    metaRef.current = meta
  }, [meta])
  const flushRef = useRef<() => void>(() => {})
  // Token já resolvido para o flush: no `pagehide` não dá para esperar `await getSession()`.
  const tokenRef = useRef<string | null>(null)
  useEffect(() => {
    let alive = true
    const load = () =>
      void api
        .getToken()
        .then((t) => {
          if (alive) tokenRef.current = t
        })
        .catch(() => {})
    load()
    const every = setInterval(load, 4 * 60_000)
    window.addEventListener('focus', load)
    return () => {
      alive = false
      clearInterval(every)
      window.removeEventListener('focus', load)
    }
  }, [api])

  function flush() {
    const token = tokenRef.current
    const enc = encodeURIComponent
    for (const [slideId, t] of timers.current) {
      clearTimeout(t)
      const draft = draftsRef.current[slideId]
      if (!draft) continue
      if (token) api.sendNow(companyId, `/v1/pipeline/${enc(id)}/slides/${enc(slideId)}`, 'PATCH', draft, token)
      else void api.patchSlide(companyId, id, slideId, draft, { keepalive: true }).catch(() => {})
    }
    timers.current.clear()
    for (const [field, t] of metaTimers.current) {
      clearTimeout(t)
      const v = metaRef.current[field]
      if (v === undefined) continue
      const body = { [field]: v || null }
      if (token) api.sendNow(companyId, `/v1/pipeline/${enc(id)}/carousel`, 'PATCH', body, token)
      else void api.patchCarousel(companyId, id, body, { keepalive: true }).catch(() => {})
    }
    metaTimers.current.clear()
  }
  useEffect(() => {
    flushRef.current = flush
  })
  useEffect(() => {
    const onHide = () => flushRef.current()
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      flushRef.current()
    }
  }, [])

  function takeRemote(slideId: string) {
    const t = timers.current.get(slideId)
    if (t) clearTimeout(t)
    timers.current.delete(slideId)
    setDrafts((cur) => {
      const next = { ...cur }
      delete next[slideId]
      return next
    })
    setConflicts((cur) => {
      const next = new Set(cur)
      next.delete(slideId)
      return next
    })
  }

  // Um timer por campo: trocar do CTA para a legenda não cancela o CTA.
  function changeMeta(field: 'cta' | 'caption', value: string) {
    setMeta((cur) => ({ ...cur, [field]: value }))
    const t = metaTimers.current.get(field)
    if (t) clearTimeout(t)
    metaTimers.current.set(
      field,
      setTimeout(async () => {
        metaTimers.current.delete(field)
        try {
          await api.patchCarousel(companyId, id, { [field]: value || null })
          await refresh()
          // Salvo: o campo volta a mostrar o servidor (e o que o Claude gravar depois), se não mudou no meio.
          setMeta((cur) => {
            if (cur[field] !== value) return cur
            const next = { ...cur }
            delete next[field]
            return next
          })
        } catch {
          fail()
        }
      }, SAVE_MS),
    )
  }

  async function run(p: Promise<unknown>) {
    try {
      await p
      await refresh()
    } catch {
      fail()
    }
  }

  if (card.isPending) return <Skeleton className="m-8 h-96" />
  if (!data) {
    return (
      <EmptyState
        className="m-8"
        title="Carrossel não encontrado"
        description="Só carrosséis do Instagram e documentos do LinkedIn abrem no editor."
        action={
          <Button variant="secondary" asChild>
            <Link href="/carrosseis">Voltar para Carrosséis</Link>
          </Button>
        }
      />
    )
  }

  const showAsk = params.get('origem') === '1' || slides.length === 0

  return (
    <div className="flex flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3 md:px-8">
        <Button size="icon-sm" variant="ghost" aria-label="Voltar para Carrosséis" asChild>
          <Link href="/carrosseis">
            <ArrowLeft aria-hidden />
          </Link>
        </Button>
        <PlatformIcon platform={data.platform} className="size-4" />
        <h1 className="min-w-0 flex-1 truncate font-display text-h3 text-text-primary">{data.title}</h1>
        <span className="text-caption text-text-tertiary">{LABELS.cardStatus[data.status]}</span>
        {live.claudeActive && (
          <Badge tone="brand" dot>
            Claude editando agora
          </Badge>
        )}
        <Button size="sm" variant="ghost" icon={Activity} onClick={() => setFeed(true)}>
          Atividade
        </Button>
        <Button size="sm" variant="secondary" asChild>
          <Link href={`/pipeline?card=${data.id}`}>Abrir na pipeline</Link>
        </Button>
      </header>

      <div className="flex flex-col gap-4 px-4 pt-4 pb-12 md:px-8">
        {locked && <Alert tone="info" title="A publicação está agendada: cancele na pipeline para editar os slides." />}
        {showAsk && <AskAssistantBox title={data.title} />}
        <div className="grid gap-6 md:grid-cols-[auto_minmax(0,1fr)_minmax(0,22rem)]">
          <SlideStrip
            slides={slides}
            svgs={previews.svgs}
            selected={current?.id ?? null}
            touched={live.touched}
            locked={locked}
            onSelect={setSelected}
            onMove={(from, to) => {
              const order = slides.map((s) => s.id)
              const [m] = order.splice(from, 1)
              order.splice(to, 0, m!)
              void run(api.patchCarousel(companyId, id, { order }))
            }}
            onDuplicate={(i) => void run(api.addSlide(companyId, id, { title: slides[i]!.title, body: slides[i]!.body, position: i + 2 }))}
            onRemove={setRemoving}
            onAdd={() => void run(api.addSlide(companyId, id, {}))}
          />
          <SlideStage
            index={index}
            total={slides.length}
            svg={previews.svgs[index] ?? null}
            warnings={previews.warnings}
            onPrev={() => setSelected(slides[index - 1]?.id ?? null)}
            onNext={() => setSelected(slides[index + 1]?.id ?? null)}
          />
          <Tabs defaultValue="slide">
            <TabsList>
              <TabsTrigger value="slide">Slide</TabsTrigger>
              <TabsTrigger value="carrossel">Carrossel</TabsTrigger>
              <TabsTrigger value="imagens">Imagens</TabsTrigger>
            </TabsList>
            <TabsContent value="slide" className="pt-4">
              <SlidePanel
                slide={current}
                position={index + 1}
                locked={locked}
                conflict={current ? conflicts.has(current.id) : false}
                onChange={(field, value) => current && changeSlide(current.id, field, value)}
                onTakeRemote={() => current && takeRemote(current.id)}
              />
            </TabsContent>
            <TabsContent value="carrossel" className="pt-4">
              <CarouselPanel
                cta={cta}
                caption={caption}
                templates={templates.data ?? []}
                templateId={tpl?.id}
                locked={locked}
                onCta={(v) => changeMeta('cta', v)}
                onCaption={(v) => changeMeta('caption', v)}
                onTemplate={(templateId) => void run(api.patchCarousel(companyId, id, { templateId }))}
                onSaveAs={async (name) => {
                  try {
                    const { template: t } = await api.createTemplate(companyId, { name, ...(tpl ? { fromTemplateId: tpl.id } : {}) })
                    await api.patchCarousel(companyId, id, { templateId: t.id })
                    await qc.invalidateQueries({ queryKey: ['carousel-templates', companyId] })
                    await refresh()
                    toast({ title: `Template ${t.name} salvo`, tone: 'success' })
                  } catch {
                    toast({ title: 'Não deu para salvar o template', description: 'Já existe um com esse nome?', tone: 'error' })
                  }
                }}
              />
            </TabsContent>
            <TabsContent value="imagens" className="pt-4">
              <RenderSection
                companyId={companyId}
                cardId={data.id}
                platform={data.platform}
                format={data.format}
                content={{ slides, cta: cta || null }}
                publishStatus={data.publishStatus}
                template={template}
                {...(tpl ? { templateId: tpl.id } : {})}
                templateExplicit={data.templateId !== null}
                {...(tpl?.created_at ? { templateCreatedAt: tpl.created_at } : {})}
                {...(tpl?.updated_at ? { templateUpdatedAt: tpl.updated_at } : {})}
                onWarningClick={(n) => setSelected(slides[n - 1]?.id ?? null)}
                api={renderApi}
              />
            </TabsContent>
          </Tabs>
        </div>
      </div>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Tirar o slide ${(removing ?? 0) + 1}?`}
        description="O slide sai do carrossel."
        confirmLabel="Tirar slide"
        destructive
        onConfirm={() => {
          const s = removing !== null ? slides[removing] : undefined
          setRemoving(null)
          if (s) void run(api.removeSlide(companyId, id, s.id))
        }}
      />
      <ActivityDrawer open={feed} onOpenChange={setFeed} activity={live.activity} slides={slides} userId={userId} />
    </div>
  )
}

export type { EditorCard }
