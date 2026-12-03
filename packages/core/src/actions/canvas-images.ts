import { randomUUID } from 'node:crypto'
import { sql as dsql } from 'drizzle-orm'
import { withUser, type Tx } from '@repo/db'
import {
  applyOps,
  findSlot,
  IMAGE_BRIEF_MAX,
  newElementId,
  PAGE_WIDTH,
  parseCanvas,
  RATIO_HEIGHT,
  type CanvasOp,
  type CanvasPage,
  type CanvasPlatform,
  type ImageEl,
} from '@repo/render/canvas'
import type { RequestContext } from '../context.js'
import { guard, lockCanvasCard, save, stylesTx } from './canvas.js'
import { ActionError, originOf, type ActionDeps, type ImageAspect } from './deps.js'

/**
 * Imagens do Canva (spec 2026-12-03-canva-estilo-com-imagens-design.md): o assistente pede a imagem de um
 * espaço da página (por URL ou gerada por prompt); o doc grava na hora `brief`/`cutout` e um `pending`
 * (o editor mostra "buscando imagem…") e o job `canvas_image` busca ou gera, sobe a foto e a liga ao espaço.
 */

/** Teto de imagens geradas por IA por company e por dia de São Paulo (busca por URL não tem teto). */
export const CANVAS_IMAGE_DAILY_LIMIT = 30
const URL_MAX = 2000
const PROMPT_MIN = 3
const PROMPT_MAX = 2000

export type CanvasImageSource = { url: string } | { prompt: string }

const ASPECTS: [ImageAspect, number][] = [
  ['1:1', 1],
  ['3:4', 3 / 4],
  ['4:3', 4 / 3],
  ['9:16', 9 / 16],
  ['16:9', 16 / 9],
]
/** A proporção aceita pela geração mais próxima da caixa (em escala log, 2:1 e 1:2 ficam simétricos). */
export function aspectOf(w: number, h: number): ImageAspect {
  const r = Math.log(w / h)
  let best = ASPECTS[0]!
  for (const a of ASPECTS) if (Math.abs(Math.log(a[1]) - r) < Math.abs(Math.log(best[1]) - r)) best = a
  return best[0]
}

function parseSource(source: unknown): { mode: 'url'; url: string } | { mode: 'prompt'; prompt: string } {
  const s = (source ?? {}) as { url?: unknown; prompt?: unknown }
  if (typeof s.url === 'string' && s.prompt === undefined) {
    const url = s.url.trim()
    let ok = url.length > 0 && url.length <= URL_MAX
    if (ok) {
      try {
        ok = ['http:', 'https:'].includes(new URL(url).protocol)
      } catch {
        ok = false
      }
    }
    if (!ok) throw new ActionError('invalid_url', `source.url: link http(s) de até ${URL_MAX} caracteres`)
    return { mode: 'url', url }
  }
  if (typeof s.prompt === 'string' && s.url === undefined) {
    const prompt = s.prompt.trim()
    if (prompt.length < PROMPT_MIN || prompt.length > PROMPT_MAX) {
      throw new ActionError('invalid_args', `source.prompt: de ${PROMPT_MIN} a ${PROMPT_MAX} caracteres`)
    }
    return { mode: 'prompt', prompt }
  }
  throw new ActionError('invalid_args', 'source: { url } ou { prompt }')
}

/**
 * Gerações do dia (SP) da company: fotos `generated` já criadas + jobs `canvas_image` na fila ou rodando.
 * O `job` não guarda o modo, então os pedidos por URL em andamento também contam (conservador).
 */
export async function generatedTodayTx(tx: Tx, companyId: string): Promise<number> {
  const day = dsql`(date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')`
  const rows = await tx.execute<{ n: number }>(dsql`
    select (
      (select count(*) from public.carousel_photo
        where company_id = ${companyId} and source = 'generated' and created_at >= ${day})
      + (select count(*) from public.job
        where company_id = ${companyId} and kind = 'canvas_image' and status in ('queued', 'running') and created_at >= ${day})
    )::int as n`)
  return Number((rows as unknown as { n: number }[])[0]?.n ?? 0)
}

/**
 * Pede a imagem de um espaço: `elementId` (uma imagem da página) ou `slot` (padrão `hero`); o espaço pode
 * ser o fundo da página (`cover_photo`). Página sem o espaço ganha uma imagem com esse `slot` na metade
 * de baixo. Grava `brief`/`cutout`/`pending` no doc (card travado → `conflict`) e enfileira `canvas_image`.
 */
export async function requestCanvasImage(
  deps: ActionDeps,
  ctx: RequestContext,
  a: {
    cardId: string
    pageId: string
    slot?: string
    elementId?: string
    source: CanvasImageSource
    cutout?: boolean
    brief?: string
  },
): Promise<{
  jobId: string
  elementId: string | null
  target: 'element' | 'background'
}> {
  const src = parseSource(a.source)
  if (a.brief !== undefined && (typeof a.brief !== 'string' || [...a.brief].length > IMAGE_BRIEF_MAX)) {
    throw new ActionError('invalid_args', `brief: até ${IMAGE_BRIEF_MAX} caracteres`)
  }
  if (a.cutout !== undefined && typeof a.cutout !== 'boolean') throw new ActionError('invalid_args', 'cutout: true ou false')
  if (src.mode === 'prompt' && !deps.imageGeneration) {
    throw new ActionError('not_configured', 'gerar imagem não está ligado neste servidor; busque a imagem por URL')
  }
  const pending = randomUUID()

  const placed = await withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockCanvasCard(tx, ctx, a.cardId)
    if (!card.canvas) throw new ActionError('not_canvas', 'o card ainda não tem carrossel do Canva (create_canvas)')
    const before = guard(() => parseCanvas(card.canvas))
    const page = before.pages.find((p) => p.id === a.pageId)
    if (!page) throw new ActionError('not_found', `página ${a.pageId}`)
    if (src.mode === 'prompt' && (await generatedTodayTx(tx, ctx.companyId)) >= CANVAS_IMAGE_DAILY_LIMIT) {
      throw new ActionError(
        'quota_exceeded',
        `limite de ${CANVAS_IMAGE_DAILY_LIMIT} imagens geradas por dia; volta amanhã às 0h. Busque a imagem por URL`,
      )
    }

    const height = RATIO_HEIGHT[before.ratio]
    const look = {
      ...(a.brief !== undefined ? { brief: a.brief } : {}),
      ...(a.cutout !== undefined ? { cutout: a.cutout } : {}),
    }
    let op: CanvasOp
    let target: 'element' | 'background'
    let elementId: string | null
    let aspect: ImageAspect
    const onElement = (el: ImageEl) => {
      op = {
        op: 'el.set',
        page: page.id,
        id: el.id,
        patch: { ...look, pending },
      }
      target = 'element'
      elementId = el.id
      aspect = aspectOf(el.w, el.h)
    }
    if (a.elementId !== undefined) {
      const el = page.elements.find((e): e is ImageEl => e.id === a.elementId && e.kind === 'image')
      if (!el) throw new ActionError('not_found', `imagem ${a.elementId} na página ${page.id}`)
      onElement(el)
    } else {
      const slot = a.slot ?? 'hero'
      const found = findSlot(page, slot)
      if (found?.target === 'element') onElement(found.el)
      else if (found?.target === 'background') {
        // O fundo não tem `cutout` nem `brief`: recortar não faz sentido nele (recusa); o `brief` é ignorado.
        if (a.cutout === true) throw new ActionError('invalid_args', 'o fundo da página não aceita cutout: use um espaço de imagem')
        op = { op: 'page.set', id: page.id, background: { pending } }
        target = 'background'
        elementId = null
        aspect = aspectOf(PAGE_WIDTH, height)
      } else {
        const half = Math.round(height / 2)
        const el: ImageEl = {
          id: newElementId(),
          kind: 'image',
          x: 0,
          y: height - half,
          w: PAGE_WIDTH,
          h: half,
          rotate: 0,
          opacity: 1,
          photo_id: null,
          fit: 'cover',
          radius: 0,
          cutout: a.cutout ?? false,
          brief: a.brief ?? null,
          slot,
          required: false,
          pending,
        }
        op = { op: 'el.add', page: page.id, el }
        target = 'element'
        elementId = el.id
        aspect = aspectOf(el.w, el.h)
      }
    }

    const styles = await stylesTx(tx, ctx)
    const { doc, touched } = guard(() => applyOps(before, [op!], styles, card.platform as CanvasPlatform))
    await save(tx, ctx, card.id, doc, touched)
    return { target: target!, elementId: elementId!, aspect: aspect! }
  })

  let jobId: string
  try {
    ;({ jobId } = await deps.jobs.enqueueCanvasImage({
      companyId: ctx.companyId,
      cardId: a.cardId,
      pageId: a.pageId,
      elementId: placed.elementId,
      target: placed.target,
      pending,
      ...(src.mode === 'url' ? { mode: 'url' as const, url: src.url } : { mode: 'prompt' as const, prompt: src.prompt }),
      aspect: placed.aspect,
      ...originOf(ctx),
    }))
  } catch (err) {
    await clearPending(deps, ctx, a.cardId, a.pageId, pending).catch(() => {})
    throw err
  }
  return { jobId, elementId: placed.elementId, target: placed.target }
}

/**
 * Onde está o pedido `pending` na página: o elemento de imagem ou o fundo que guarda esse id (único por
 * pedido). Segue o espaço mesmo que a troca de layout tenha recriado o elemento ou levado o espaço ao fundo.
 */
function findPending(page: CanvasPage, pending: string): { target: 'element'; el: ImageEl } | { target: 'background' } | null {
  if (page.background.pending === pending) return { target: 'background' }
  const el = page.elements.find((e): e is ImageEl => e.kind === 'image' && e.pending === pending)
  return el ? { target: 'element', el } : null
}

/** Tira o `pending` que este pedido gravou (se ainda for o dele), para o espaço não ficar "buscando" para sempre. */
async function clearPending(deps: ActionDeps, ctx: RequestContext, cardId: string, pageId: string, pending: string) {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockCanvasCard(tx, ctx, cardId)
    if (!card.canvas) return 'superseded' as const
    const before = guard(() => parseCanvas(card.canvas))
    const page = before.pages.find((p) => p.id === pageId)
    if (!page) return 'superseded' as const
    const ops: CanvasOp[] = []
    if (page.background.pending === pending) ops.push({ op: 'page.set', id: page.id, background: { pending: null } })
    for (const e of page.elements)
      if (e.kind === 'image' && e.pending === pending)
        ops.push({
          op: 'el.set',
          page: page.id,
          id: e.id,
          patch: { pending: null },
        })
    if (!ops.length) return 'superseded' as const
    const styles = await stylesTx(tx, ctx)
    const { doc, touched } = guard(() => applyOps(before, ops, styles, card.platform as CanvasPlatform))
    await save(tx, ctx, card.id, doc, touched)
    return 'cleared' as const
  })
}

/**
 * O job `canvas_image` falhou de vez: tira o `pending` do espaço (só se ainda for o deste pedido), como
 * quem pediu. Card travado (publicação agendada) fica como está (`card_locked`); card ou página que
 * sumiram, ou pedido já substituído, não mudam nada (`superseded`).
 */
export async function clearCanvasImage(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { cardId: string; pageId: string; pending: string },
): Promise<'cleared' | 'superseded' | 'card_locked'> {
  try {
    return await clearPending(deps, ctx, a.cardId, a.pageId, a.pending)
  } catch (err) {
    if (err instanceof ActionError && err.code === 'conflict') return 'card_locked'
    if (err instanceof ActionError && (err.code === 'not_found' || err.code === 'not_canvas')) return 'superseded'
    throw err
  }
}

/**
 * O job `canvas_image` terminou: liga a foto ao espaço que esperava por ela, como quem pediu (pelo mesmo
 * caminho de gravação das operações, então o `card_activity` e o editor ao vivo reagem). Só aplica se o
 * `pending` gravado no espaço ainda é o deste pedido; senão outro pedido o substituiu (`superseded`) e o doc fica intacto.
 */
export async function attachCanvasImage(
  deps: ActionDeps,
  ctx: RequestContext,
  a: {
    cardId: string
    pageId: string
    elementId: string | null
    target: 'element' | 'background'
    pending: string
    photoId: string
  },
): Promise<'applied' | 'card_locked' | 'element_gone' | 'superseded'> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    let card: Awaited<ReturnType<typeof lockCanvasCard>>
    try {
      card = await lockCanvasCard(tx, ctx, a.cardId)
    } catch (err) {
      if (err instanceof ActionError && err.code === 'conflict') return 'card_locked' as const
      // Card apagado ou que não é do Canva entra em `element_gone` de propósito: o conjunto de resultados é fechado e nada mais a fazer.
      if (err instanceof ActionError && (err.code === 'not_found' || err.code === 'not_canvas')) return 'element_gone' as const
      throw err
    }
    if (!card.canvas) return 'element_gone' as const
    const before = guard(() => parseCanvas(card.canvas))
    const page = before.pages.find((p) => p.id === a.pageId)
    if (!page) return 'element_gone' as const
    // Acha o espaço pelo `pending` (a troca de layout recria o elemento com outro id, ou leva o espaço ao fundo).
    const at = findPending(page, a.pending)
    if (!at) {
      if (a.target === 'background') return 'superseded' as const
      return page.elements.some((e) => e.id === a.elementId && e.kind === 'image') ? ('superseded' as const) : ('element_gone' as const)
    }
    const op: CanvasOp =
      at.target === 'background'
        ? { op: 'page.set', id: page.id, background: { photo_id: a.photoId, pending: null } }
        : { op: 'el.set', page: page.id, id: at.el.id, patch: { photo_id: a.photoId, pending: null } }
    const styles = await stylesTx(tx, ctx)
    const { doc, touched } = guard(() => applyOps(before, [op], styles, card.platform as CanvasPlatform))
    await save(tx, ctx, card.id, doc, touched)
    return 'applied' as const
  })
}
