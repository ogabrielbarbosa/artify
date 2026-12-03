import { and, desc, eq, inArray, sql as dsql } from 'drizzle-orm'
import { schema, withUser, type Tx } from '@repo/db'
import {
  adaptToRatio,
  applyOps,
  CanvasError,
  canvasHash,
  estimateOverflow,
  fillOf,
  newCanvas,
  parseCanvas,
  parseElement,
  ratiosFor,
  roleCapacity,
  RATIOS,
  SYSTEM_STYLES,
  type CanvasDoc,
  type CanvasOp,
  type CanvasPlatform,
  type CanvasStyle,
  type CanvasTheme,
  type Fill,
  type ImageEl,
  type LayoutTemplate,
  type Ratio,
  type Touched,
} from '@repo/render/canvas'
import type { RequestContext } from '../context.js'
import { ActionError, isUuid, originOf, type ActionDeps } from './deps.js'
import { lockCard, type PipelineCardRow } from './pipeline.js'
import { logActivity } from './slides.js'
import { CANVAS_IMAGE_DAILY_LIMIT, generatedTodayTx } from './canvas-images.js'
import { listCarouselPhotosTx } from './carousel-photos.js'
import { NOE_RULES } from './carousel-editor.js'
import { FONTS, type FontKey } from '@repo/render/hash'

/**
 * Canva: o carrossel de elementos soltos (spec 2026-11-30-canva-carrossel-design.md). O doc vive em
 * `pipeline_card.canvas`; cada escrita é uma lista de operações atômicas com o card travado, e grava
 * `card_activity` `canvas_set` para o app aberto ver ao vivo. As imagens são geradas pelo app de
 * desktop, que avisa com `completeCanvasExport`; publicar exige a exportação do doc atual.
 */

export type CanvasExportState = 'fresh' | 'stale' | 'none'
export type CanvasWarning = { page: number; element?: string; code: 'text_overflow' | 'photo_missing' | 'image_missing' }

const LOCKED_PUBLISH = new Set(['scheduled', 'publishing', 'published'])
export const isCanvasFormat = (c: { platform: string; format: string }) =>
  (c.platform === 'instagram' && c.format === 'carousel') || (c.platform === 'linkedin' && c.format === 'document')

export const guard = <T>(fn: () => T): T => {
  try {
    return fn()
  } catch (e) {
    if (e instanceof CanvasError) throw new ActionError('invalid_canvas', e.detail)
    throw e
  }
}

/** Estado das imagens: o hash gravado na exportação contra o doc atual. */
export function canvasExportState(card: Pick<PipelineCardRow, 'canvas' | 'canvasExport'>): CanvasExportState {
  if (!card.canvasExport || !card.canvas) return 'none'
  try {
    return card.canvasExport.hash === canvasHash(parseCanvas(card.canvas)) ? 'fresh' : 'stale'
  } catch {
    return 'stale'
  }
}

/** Publicar um carrossel do Canva exige as imagens do doc atual. */
export function assertCanvasExported(card: Pick<PipelineCardRow, 'canvas' | 'canvasExport'>): void {
  if (card.canvas && canvasExportState(card) !== 'fresh') {
    throw new ActionError('canvas_not_exported', 'abra o carrossel no app artify para gerar as imagens')
  }
}

/** Ferramentas do carrossel antigo recusam card do Canva. */
export function assertNotCanvas(card: Pick<PipelineCardRow, 'canvas'>): void {
  if (card.canvas) throw new ActionError('use_canvas', 'este carrossel é do Canva: use as ferramentas do Canva (get_canvas_kit)')
}

// --- estilos ---

function parseStyleRow(row: { id: string; name: string; doc: Record<string, unknown> }): CanvasStyle | null {
  try {
    const d = row.doc as { ratio?: unknown; theme?: unknown; layouts?: unknown }
    const ratio = RATIOS.includes(d.ratio as Ratio) ? (d.ratio as Ratio) : '4:5'
    const probe = parseCanvas({ v: 1, rev: 0, ratio: '4:5', style: 'x', theme: d.theme, pages: [] })
    const layouts: Record<string, LayoutTemplate> = {}
    for (const [name, l] of Object.entries((d.layouts ?? {}) as Record<string, LayoutTemplate>)) {
      const parsed = parseCanvas({ v: 1, rev: 0, ratio: '4:5', style: 'x', theme: d.theme, pages: [{ id: 'p_00000000', layout: name, background: l.background, elements: l.elements }] })
      layouts[name] = { background: parsed.pages[0]!.background, elements: parsed.pages[0]!.elements }
    }
    return { id: row.id, name: row.name, ratio, theme: probe.theme, layouts }
  } catch {
    return null // estilo corrompido não derruba a lista
  }
}

async function companyStylesTx(tx: Tx, ctx: RequestContext): Promise<CanvasStyle[]> {
  const rows = await tx
    .select({ id: schema.canvasStyle.id, name: schema.canvasStyle.name, doc: schema.canvasStyle.doc })
    .from(schema.canvasStyle)
    .where(eq(schema.canvasStyle.companyId, ctx.companyId))
    .orderBy(desc(schema.canvasStyle.createdAt))
  return rows.map(parseStyleRow).filter((s): s is CanvasStyle => !!s)
}

export async function stylesTx(tx: Tx, ctx: RequestContext) {
  const all = [...SYSTEM_STYLES, ...(await companyStylesTx(tx, ctx))]
  return { all, get: (id: string) => all.find((s) => s.id === id) }
}

export async function listCanvasStyles(deps: ActionDeps, ctx: RequestContext): Promise<CanvasStyle[]> {
  return withUser(deps.sql, ctx.userId, async (tx) => (await stylesTx(tx, ctx)).all)
}

/** Guarda o carrossel do card como estilo: a primeira página de cada layout vira o modelo, sem os textos. */
export async function saveCanvasStyle(deps: ActionDeps, ctx: RequestContext, a: { name: string; fromCardId: string }): Promise<CanvasStyle> {
  const name = a.name?.trim() ?? ''
  if (!name || name.length > 60) throw new ActionError('invalid_args', 'name: de 1 a 60 caracteres')
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockCard(tx, ctx, a.fromCardId)
    if (!card.canvas) throw new ActionError('not_canvas', 'o card não tem carrossel do Canva')
    const doc = guard(() => parseCanvas(card.canvas))
    const styles = await stylesTx(tx, ctx)
    const base = styles.get(doc.style) ?? SYSTEM_STYLES[0]!
    const layouts: Record<string, LayoutTemplate> = { ...base.layouts }
    const seen = new Set<string>()
    for (const p of doc.pages) {
      if (seen.has(p.layout)) continue
      seen.add(p.layout)
      const at45 = adaptToRatio(p, doc.ratio, '4:5')
      layouts[p.layout] = {
        background: at45.background,
        elements: at45.elements.map((e) => (e.kind === 'text' && (e.role === 'title' || e.role === 'body' || e.role === 'cta') ? { ...e, text: '' } : e)),
      }
    }
    const o = originOf(ctx)
    const [row] = await tx
      .insert(schema.canvasStyle)
      .values({ companyId: ctx.companyId, name, doc: { ratio: doc.ratio, theme: doc.theme, layouts }, origin: o.origin, originDetail: o.originDetail, createdBy: o.createdBy })
      .returning({ id: schema.canvasStyle.id, name: schema.canvasStyle.name, doc: schema.canvasStyle.doc })
    return parseStyleRow(row!)!
  })
}

export async function deleteCanvasStyle(deps: ActionDeps, ctx: RequestContext, id: string): Promise<void> {
  if (!isUuid(id)) throw new ActionError('not_found')
  const rows = await withUser(deps.sql, ctx.userId, (tx) =>
    tx
      .delete(schema.canvasStyle)
      .where(and(eq(schema.canvasStyle.id, id), eq(schema.canvasStyle.companyId, ctx.companyId)))
      .returning({ id: schema.canvasStyle.id }),
  )
  if (!rows.length) throw new ActionError('not_found')
}

// --- doc ---

/**
 * Avisos do doc: texto que não cabe, foto que não existe (ou não está pronta) e espaço de imagem
 * obrigatório vazio (`image_missing`: imagem `required` sem foto, ou fundo que é espaço sem foto).
 */
export async function warningsTx(tx: Tx, ctx: RequestContext, doc: CanvasDoc): Promise<CanvasWarning[]> {
  const out: CanvasWarning[] = estimateOverflow(doc)
  const refs: { page: number; element?: string; photo: string }[] = []
  doc.pages.forEach((p, i) => {
    if (p.background.photo_id) refs.push({ page: i + 1, photo: p.background.photo_id })
    else if (p.background.slot) out.push({ page: i + 1, code: 'image_missing' })
    for (const e of p.elements) {
      if (e.kind !== 'image') continue
      if (e.photo_id) refs.push({ page: i + 1, element: e.id, photo: e.photo_id })
      else if (e.required) out.push({ page: i + 1, element: e.id, code: 'image_missing' })
    }
  })
  if (refs.length) {
    const ok = await tx
      .select({ id: schema.carouselPhoto.id })
      .from(schema.carouselPhoto)
      .where(and(eq(schema.carouselPhoto.companyId, ctx.companyId), eq(schema.carouselPhoto.ready, true), inArray(schema.carouselPhoto.id, [...new Set(refs.map((r) => r.photo))])))
    const have = new Set(ok.map((r) => r.id))
    for (const r of refs) if (!have.has(r.photo)) out.push({ page: r.page, ...(r.element ? { element: r.element } : {}), code: 'photo_missing' })
  }
  return out
}

export async function lockCanvasCard(tx: Tx, ctx: RequestContext, cardId: string) {
  const card = await lockCard(tx, ctx, cardId)
  if (!isCanvasFormat(card)) throw new ActionError('not_canvas', 'só carrossel do Instagram ou documento do LinkedIn')
  if (LOCKED_PUBLISH.has(card.publishStatus)) throw new ActionError('conflict', 'cancele a publicação para editar o carrossel')
  return card
}

export async function save(tx: Tx, ctx: RequestContext, cardId: string, doc: CanvasDoc, touched: Touched) {
  await tx
    .update(schema.pipelineCard)
    .set({ canvas: doc as unknown as Record<string, unknown> })
    .where(and(eq(schema.pipelineCard.id, cardId), eq(schema.pipelineCard.companyId, ctx.companyId)))
  await logActivity(tx, ctx, { cardId, slideId: touched.pages[0] ?? null, action: 'canvas_set', fields: touched.elements.slice(0, 40) })
}

export type CanvasCardInfo = { id: string; title: string; platform: CanvasPlatform; format: string; publish_status: string }
const infoOf = (c: PipelineCardRow): CanvasCardInfo => ({ id: c.id, title: c.title, platform: c.platform as CanvasPlatform, format: c.format, publish_status: c.publishStatus })

export async function getCanvas(
  deps: ActionDeps,
  ctx: RequestContext,
  cardId: string,
): Promise<{ card: CanvasCardInfo; doc: CanvasDoc | null; export: CanvasExportState; warnings: CanvasWarning[] }> {
  if (!isUuid(cardId)) throw new ActionError('not_found')
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const [card] = await tx
      .select()
      .from(schema.pipelineCard)
      .where(and(eq(schema.pipelineCard.id, cardId), eq(schema.pipelineCard.companyId, ctx.companyId)))
    if (!card) throw new ActionError('not_found')
    if (!isCanvasFormat(card)) throw new ActionError('not_canvas', 'só carrossel do Instagram ou documento do LinkedIn')
    const doc = card.canvas ? guard(() => parseCanvas(card.canvas)) : null
    return { card: infoOf(card), doc, export: canvasExportState(card), warnings: doc ? await warningsTx(tx, ctx, doc) : [] }
  })
}

export async function createCanvas(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { cardId: string; style?: string; ratio?: Ratio; replace?: boolean; pages?: { layout: string; fill?: Fill }[] },
): Promise<{ doc: CanvasDoc; warnings: CanvasWarning[] }> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockCanvasCard(tx, ctx, a.cardId)
    if (card.canvas && !a.replace) throw new ActionError('already_exists', 'o card já tem carrossel do Canva (use replace para recomeçar)')
    const styles = await stylesTx(tx, ctx)
    const style = styles.get(a.style ?? 'twitter')
    if (!style) throw new ActionError('invalid_canvas', `style ${a.style}`)
    const platform = card.platform as CanvasPlatform
    const ratio = a.ratio ?? (ratiosFor(platform).includes(style.ratio) ? style.ratio : '4:5')
    if (!ratiosFor(platform).includes(ratio)) throw new ActionError('invalid_canvas', `ratio ${ratio} em ${platform}`)
    const prev = card.canvas ? (card.canvas as { rev?: number }).rev ?? 0 : -1
    const doc = guard(() => parseCanvas({ ...newCanvas(style, ratio, a.pages?.length ? a.pages : undefined), rev: prev + 1 }))
    await save(tx, ctx, card.id, doc, { pages: doc.pages.map((p) => p.id), elements: [] })
    return { doc, warnings: await warningsTx(tx, ctx, doc) }
  })
}

export async function applyCanvasOps(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { cardId: string; ops: CanvasOp[]; baseRev?: number },
): Promise<{ doc: CanvasDoc; touched: Touched; concurrent: boolean; warnings: CanvasWarning[] }> {
  if (!Array.isArray(a.ops) || a.ops.length > 200) throw new ActionError('invalid_canvas', 'ops: lista de até 200 operações')
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockCanvasCard(tx, ctx, a.cardId)
    if (!card.canvas) throw new ActionError('not_canvas', 'o card ainda não tem carrossel do Canva (create_canvas)')
    const before = guard(() => parseCanvas(card.canvas))
    const styles = await stylesTx(tx, ctx)
    const { doc, touched } = guard(() => applyOps(before, a.ops, styles, card.platform as CanvasPlatform))
    await save(tx, ctx, card.id, doc, touched)
    return { doc, touched, concurrent: a.baseRev !== undefined && a.baseRev !== before.rev, warnings: await warningsTx(tx, ctx, doc) }
  })
}

/** O app terminou de gerar as imagens do doc com este hash (já gravadas em `card_media`). */
export async function completeCanvasExport(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { cardId: string; hash: string; count: number },
): Promise<{ export: CanvasExportState }> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockCard(tx, ctx, a.cardId)
    if (!card.canvas) throw new ActionError('not_canvas', 'o card não tem carrossel do Canva')
    if (a.hash !== canvasHash(guard(() => parseCanvas(card.canvas)))) throw new ActionError('stale_export', 'o carrossel mudou durante a exportação; gere de novo')
    const canvasExport = { hash: a.hash, at: new Date().toISOString(), count: Math.max(0, Math.trunc(a.count)) }
    await tx
      .update(schema.pipelineCard)
      .set({ canvasExport })
      .where(and(eq(schema.pipelineCard.id, card.id), eq(schema.pipelineCard.companyId, ctx.companyId)))
    return { export: 'fresh' as const }
  })
}

/**
 * A pessoa entrou pelo app de desktop: o assistente passa a criar carrossel no Canva. Liga as companies
 * de que ela é membro (função `enable_canvas`, que vale também para quem não é dono nem admin).
 */
export async function enableCanvas(deps: ActionDeps, ctx: RequestContext): Promise<void> {
  await withUser(deps.sql, ctx.userId, (tx) => tx.execute(dsql`select public.enable_canvas()`))
}

/**
 * Começo de uma exportação: apaga o registro da anterior, antes de trocar a mídia do card. Se a troca
 * acabar no meio (ou o doc mudar e a conclusão der `stale_export`), o card fica sem exportação válida em
 * vez de dizer "atualizada" com imagens de outra versão.
 */
export async function startCanvasExport(deps: ActionDeps, ctx: RequestContext, a: { cardId: string }): Promise<void> {
  await withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockCard(tx, ctx, a.cardId)
    if (!card.canvas) throw new ActionError('not_canvas', 'o card não tem carrossel do Canva')
    await tx
      .update(schema.pipelineCard)
      .set({ canvasExport: null })
      .where(and(eq(schema.pipelineCard.id, card.id), eq(schema.pipelineCard.companyId, ctx.companyId)))
  })
}

/** Espaço de imagem de um layout: o `slot` que `set_canvas_image` pede, se é obrigatório, se já nasce recortado e onde cai. */
export type CanvasKitSlot = { slot: string; required: boolean; cutout: boolean; target: 'element' | 'background' }

function slotsOf(layout: { background: { slot: string | null }; elements: { kind: string }[] }): CanvasKitSlot[] {
  const out: CanvasKitSlot[] = []
  for (const e of layout.elements as ImageEl[]) {
    if (e.kind === 'image' && e.slot) out.push({ slot: e.slot, required: e.required, cutout: e.cutout, target: 'element' })
  }
  // Fundo que é espaço é sempre obrigatório: sem foto, a página exporta só a cor (os avisos dão `image_missing`).
  if (layout.background.slot) out.push({ slot: layout.background.slot, required: true, cutout: false, target: 'background' })
  return out
}

export type CanvasKit = {
  /** Gerar imagem por prompt está ligado neste servidor (senão só por URL). */
  image_generation: boolean
  image_daily_limit: number
  /** Gerações do dia (SP) já usadas, contadas como na cota. */
  generated_today: number
  styles: { id: string; name: string; system: boolean; ratio: Ratio; layouts: { name: string; roles: Record<string, number>; slots: CanvasKitSlot[] }[] }[]
  fonts: { key: FontKey; label: string }[]
  photos: { id: string; width: number; height: number }[]
  rules: string
  card?: {
    id: string
    title: string
    platform: CanvasPlatform
    ratios: Ratio[]
    canvas: boolean
    ratio: Ratio | null
    style: string | null
    export: CanvasExportState
    pages: { id: string; position: number; layout: string; texts: Fill; background_photo: string | null }[]
    warnings: CanvasWarning[]
  }
}

/** Tudo que o assistente precisa para montar um carrossel no Canva (e, com card, o estado dele). */
export async function getCanvasKit(deps: ActionDeps, ctx: RequestContext, a: { cardId?: string }): Promise<CanvasKit> {
  const card = a.cardId ? await getCanvas(deps, ctx, a.cardId) : null
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const styles = await stylesTx(tx, ctx)
    const ratio = card?.doc?.ratio ?? '4:5'
    const photos = await listCarouselPhotosTx(tx, ctx.companyId)
    const kit: CanvasKit = {
      image_generation: !!deps.imageGeneration,
      image_daily_limit: CANVAS_IMAGE_DAILY_LIMIT,
      generated_today: await generatedTodayTx(tx, ctx.companyId),
      styles: styles.all.map((s) => ({
        id: s.id,
        name: s.name,
        system: SYSTEM_STYLES.includes(s),
        ratio: s.ratio,
        layouts: Object.keys(s.layouts).map((name) => ({ name, roles: roleCapacity(s, name, ratio) as Record<string, number>, slots: slotsOf(s.layouts[name]!) })),
      })),
      fonts: (Object.keys(FONTS) as FontKey[]).map((key) => ({ key, label: FONTS[key].label })),
      photos: photos.map((p) => ({ id: p.id, width: p.width, height: p.height })),
      rules: NOE_RULES,
    }
    if (card) {
      kit.card = {
        id: card.card.id,
        title: card.card.title,
        platform: card.card.platform,
        ratios: ratiosFor(card.card.platform),
        canvas: !!card.doc,
        ratio: card.doc?.ratio ?? null,
        style: card.doc?.style ?? null,
        export: card.export,
        pages: (card.doc?.pages ?? []).map((p, i) => ({ id: p.id, position: i + 1, layout: p.layout, texts: fillOf(p), background_photo: p.background.photo_id })),
        warnings: card.warnings,
      }
    }
    return kit
  })
}

export type { CanvasDoc, CanvasOp, CanvasStyle, CanvasTheme, Ratio }
// Reexporta para os transportes validarem elementos avulsos (ex.: el.add vindo do MCP).
export { parseElement }
