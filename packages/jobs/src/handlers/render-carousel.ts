import { randomUUID } from 'node:crypto'
import {
  deckHash,
  mergeDesign,
  parseDesign,
  renderContentProblem,
  type CarouselDesign,
  type SlideWarning,
} from '@repo/render/hash'
import type { JobDeps } from '../deps.js'
import { loadBrand } from '../render/brand.js'
import { renderableFormat, SlideContent } from '../render/content.js'
import { failJob, markJobRunning } from '../store/jobs.js'

export type RenderCarouselData = {
  jobId: string
  companyId: string
  cardId: string
  /** Visual efetivo ao enfileirar; ausente = job antigo na fila (carrega marca + override do card). */
  design?: CarouselDesign
  /** Só em jobs enfileirados antes do formato único; ignorados (o visual vem de `design`). */
  template?: string
  templateId?: string
  /** Substituir a mídia subida à mão (a pessoa confirmou). Ausente = `false`. */
  replace?: boolean
}

/** O card mudou entre o enfileirar e o gravar: a troca não acontece. */
class RenderConflict extends Error {}
const LOCKED = new Set(['scheduled', 'publishing', 'published'])

const W = 1080
const H = 1350

/**
 * Job `render_carousel`: desenha os slides do card no formato único, no visual do
 * payload (ou o efetivo de agora), com as fotos dos slides, sobe os JPEGs (e o PDF do documento) no `card-media` e,
 * numa transação, troca o render anterior e a mídia subida à mão. No documento
 * do LinkedIn só o PDF vira `card_media` (a regra de D não aceita imagem); os
 * JPEGs ficam em `carousel_render.slide_paths` (miniaturas). Os objetos das
 * linhas apagadas vão para a lixeira de D (`card_media_trash`).
 */
export async function renderCarousel(deps: JobDeps, data: RenderCarouselData): Promise<void> {
  const { sql } = deps
  const { jobId, companyId, cardId } = data
  if (!deps.cardMedia) return failJob(sql, jobId, 'not_configured')
  const store = deps.cardMedia

  const [card] = await sql<{ platform: string; format: string; content: unknown; publish_status: string }[]>`
    select platform, format, content, publish_status from public.pipeline_card where id = ${cardId} and company_id = ${companyId}`
  if (!card) return failJob(sql, jobId, 'not_found')
  const kind = renderableFormat(card.platform, card.format)
  const parsed = SlideContent.safeParse(card.content ?? {})
  const slides = parsed.success ? parsed.data.slides : []
  if (!kind || renderContentProblem(card.platform as 'instagram' | 'linkedin', slides)) {
    return failJob(sql, jobId, 'invalid_content')
  }
  if (LOCKED.has(card.publish_status)) return failJob(sql, jobId, 'conflict')
  const cta = parsed.success ? parsed.data.cta : null

  const design = await resolveDesign(sql, companyId, cardId, data.design)
  const [job] = await sql<{ origin: string; origin_detail: string | null; created_by: string | null }[]>`
    select origin, origin_detail, created_by from public.job where id = ${jobId}`

  await markJobRunning(sql, jobId)
  await sql`update public.job set total = ${slides.length}, progress = 0 where id = ${jobId}`
  const brand = await loadBrand(deps, companyId, card.platform)
  // satori/sharp só carregam aqui: o MCP na Vercel importa `@repo/jobs` só
  // para enfileirar e não leva o `hb.wasm` do harfbuzz no pacote da função.
  const { renderDeckSvgs, svgToJpeg, jpegsToPdf } = await import('@repo/render')
  const photos = await loadPhotos(deps, companyId, slides)
  const rendered = await renderDeckSvgs({ design, brand, slides, cta, photos })
  const { svgs } = rendered
  const warnings: SlideWarning[] = rendered.warnings

  const renderId = randomUUID()
  const base = `${companyId}/${cardId}/render-${renderId}`
  const uploaded: string[] = []
  const images: { path: string; bytes: number }[] = []
  let pdf: { path: string; bytes: number } | null = null
  try {
    const jpegs: Uint8Array[] = []
    for (const [i, svg] of svgs.entries()) {
      const jpeg = await svgToJpeg(svg)
      const path = `${base}-${String(i + 1).padStart(2, '0')}.jpg`
      await store.put(path, jpeg, 'image/jpeg')
      uploaded.push(path)
      images.push({ path, bytes: jpeg.length })
      if (kind === 'document') jpegs.push(jpeg)
      await sql`update public.job set progress = progress + 1 where id = ${jobId}`
    }
    if (kind === 'document') {
      const bytes = await jpegsToPdf(jpegs)
      const path = `${base}.pdf`
      await store.put(path, bytes, 'application/pdf')
      uploaded.push(path)
      pdf = { path, bytes: bytes.length }
    }
  } catch (err) {
    await store.remove(uploaded).catch((e) => console.error('render_carousel: limpeza falhou', e))
    throw err
  }

  const origin = job?.origin ?? 'web'
  const originDetail = job?.origin_detail ?? null
  const createdBy = job?.created_by ?? null
  try {
    await sql.begin(async (tx) => {
      // Revalida com o card travado (a publicação trava o mesmo card com `for update`): publicação
      // que começou durante o render, ou imagem subida à mão sem a pessoa ter pedido para substituir.
      const [locked] = await tx<{ publish_status: string }[]>`
        select publish_status from public.pipeline_card where id = ${cardId} and company_id = ${companyId} for update`
      if (!locked || LOCKED.has(locked.publish_status)) throw new RenderConflict('publish')
      if (!data.replace) {
        const manual = await tx`
          select 1 from public.card_media
          where card_id = ${cardId} and render_id is null and kind in ('image', 'document') limit 1`
        if (manual.length) throw new RenderConflict('manual_media')
      }
      // O render anterior leva as mídias dele (cascade); a mídia subida à mão sai também. A lixeira de D apaga os objetos.
      await tx`delete from public.carousel_render where card_id = ${cardId}`
      await tx`
        delete from public.card_media
        where card_id = ${cardId} and render_id is null and kind in ('image', 'document')`
      // `template`/`style` seguem NOT NULL no banco: valores fixos (o visual de verdade está em `design`).
      await tx`
        insert into public.carousel_render (id, company_id, card_id, job_id, template, template_id, style, design, content_hash,
          slide_count, slide_paths, warnings, origin, origin_detail, created_by)
        values (${renderId}, ${companyId}, ${cardId}, ${jobId}, 'tweet', null, '{}'::jsonb, ${JSON.stringify(design)}::jsonb,
          ${deckHash({ design, slides, cta })}, ${slides.length}, ${`{${images.map((i) => `"${i.path}"`).join(',')}}`}::text[],
          ${JSON.stringify(warnings)}::jsonb, ${origin}, ${originDetail}, ${createdBy})`
      const rows =
        kind === 'carousel'
          ? images.map((img, position) => ({ ...img, kind: 'image', mime: 'image/jpeg', position, width: W, height: H }))
          : [{ ...pdf!, kind: 'document', mime: 'application/pdf', position: 0, width: null, height: null }]
      for (const r of rows) {
        await tx`
          insert into public.card_media (company_id, card_id, kind, path, mime, bytes, width, height, position, status,
            origin, origin_detail, created_by, render_id)
          values (${companyId}, ${cardId}, ${r.kind}, ${r.path}, ${r.mime}, ${r.bytes}, ${r.width}, ${r.height}, ${r.position},
            'ready', ${origin}, ${originDetail}, ${createdBy}, ${renderId})`
      }
      await tx`
        update public.job set status = 'succeeded', finished_at = now(), error = null,
          started_at = coalesce(started_at, now())
        where id = ${jobId}`
    })
  } catch (err) {
    await store.remove(uploaded).catch((e) => console.error('render_carousel: limpeza falhou', e))
    if (err instanceof RenderConflict) return failJob(sql, jobId, 'conflict')
    throw err
  }
}

/** Visual do payload; sem ele (ou inválido), o efetivo de agora: padrão < marca < override do card. */
async function resolveDesign(sql: JobDeps['sql'], companyId: string, cardId: string, payload: unknown): Promise<CarouselDesign> {
  if (payload !== undefined && payload !== null) {
    try {
      return mergeDesign(parseDesign(payload))
    } catch {
      console.warn('render_carousel: design do payload inválido; usando o efetivo atual')
    }
  }
  const layer = (v: unknown) => {
    try {
      return v == null ? {} : parseDesign(v)
    } catch {
      return {}
    }
  }
  const [look] = await sql<{ design: unknown }[]>`select design from public.carousel_look where company_id = ${companyId}`
  const [card] = await sql<{ carousel_design: unknown }[]>`select carousel_design from public.pipeline_card where id = ${cardId} and company_id = ${companyId}`
  return mergeDesign(layer(look?.design), layer(card?.carousel_design))
}

/** Baixa cada foto distinta uma vez, em sequência (máquina de 1 GB). Falha = foto fica fora (`photo_missing`). */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function loadPhotos(deps: JobDeps, companyId: string, slides: { photo_id?: string | null }[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  const ids = [...new Set(slides.map((s) => s.photo_id).filter((x): x is string => !!x && UUID_RE.test(x)))]
  if (!ids.length || !deps.carouselPhotos) return out
  const rows = await deps.sql<{ id: string; path: string }[]>`
    select id, path from public.carousel_photo where company_id = ${companyId} and id in ${deps.sql(ids)}`
  for (const r of rows) {
    try {
      const bytes = new Uint8Array(await new Response(await deps.carouselPhotos.open(r.path)).arrayBuffer())
      out[r.id] = `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`
    } catch (err) {
      console.warn(`render_carousel: foto ${r.id} não carregou`, err)
    }
  }
  return out
}
