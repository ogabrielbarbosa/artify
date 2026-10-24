import { and, asc, eq, isNull, or, sql as dsql } from 'drizzle-orm'
import { schema, withUser, type Tx } from '@repo/db'
import {
  ACCENTS,
  BACKGROUNDS,
  DEFAULT_STYLE,
  LEGACY_FONTS,
  parseTemplateOptions,
  SYSTEM_TEMPLATE_IDS,
  TEMPLATES,
  type CarouselStyle,
  type CarouselTemplate,
  type ResolvedTemplate,
  type TemplateOptions,
} from '@repo/render/hash'
import type { RequestContext } from '../context.js'
import { lockSlideCard } from './carousel-card.js'
import { ActionError, isUuid, type ActionDeps } from './deps.js'
import { logActivity } from './slides.js'

/** H — templates de carrossel: do sistema (Clássico e Tweet, só leitura) e da company. */
export type CarouselTemplateOut = {
  id: string
  name: string
  base: CarouselTemplate
  style: CarouselStyle
  options: TemplateOptions
  is_default: boolean
  system: boolean
  /** ISO; o "Desatualizadas" do render legado olha se o template mudou depois do render. */
  created_at: string
  updated_at: string
}

const T = schema.carouselTemplate
type Row = typeof T.$inferSelect

function outOf(r: Row): CarouselTemplateOut {
  let options: TemplateOptions = {}
  try {
    options = parseTemplateOptions(r.options)
  } catch {
    options = {}
  }
  return {
    id: r.id,
    name: r.name,
    base: r.base,
    style: { ...DEFAULT_STYLE, ...(r.style as CarouselStyle) },
    options,
    is_default: r.isDefault,
    system: r.companyId === null,
    created_at: new Date(r.createdAt).toISOString(),
    updated_at: new Date(r.updatedAt).toISOString(),
  }
}

/** Para o desenho: base, visual e opções. */
export const resolvedOf = (t: CarouselTemplateOut): ResolvedTemplate => ({ base: t.base, style: t.style, options: t.options })

/** Visíveis para a company: os do sistema e os dela (a RLS do superadmin enxerga todos: filtra aqui). */
async function visible(tx: Tx, companyId: string): Promise<CarouselTemplateOut[]> {
  const rows = await tx
    .select()
    .from(T)
    .where(or(isNull(T.companyId), eq(T.companyId, companyId)))
    .orderBy(dsql`${T.companyId} is not null`, asc(dsql`lower(${T.name})`))
  return rows.map(outOf)
}

async function byId(tx: Tx, companyId: string, id: string): Promise<CarouselTemplateOut | null> {
  if (!isUuid(id)) return null
  const [r] = await tx
    .select()
    .from(T)
    .where(and(eq(T.id, id), or(isNull(T.companyId), eq(T.companyId, companyId))))
  return r ? outOf(r) : null
}

async function editable(tx: Tx, companyId: string, id: string): Promise<CarouselTemplateOut> {
  const t = await byId(tx, companyId, id)
  if (!t) throw new ActionError('not_found')
  if (t.system) throw new ActionError('forbidden', 'template do sistema: duplique para editar')
  return t
}

function checkName(name: unknown): string {
  const n = typeof name === 'string' ? name.trim() : ''
  if (n.length < 1 || [...n].length > 60) throw new ActionError('invalid_body', 'name: de 1 a 60 caracteres')
  return n
}
function checkBase(base: unknown): CarouselTemplate {
  if (!TEMPLATES.includes(base as CarouselTemplate)) throw new ActionError('invalid_body', 'base: classico ou tweet')
  return base as CarouselTemplate
}
function checkStyle(style: unknown): CarouselStyle {
  const s = (style ?? {}) as Record<string, unknown>
  const lists = { background: Object.keys(BACKGROUNDS), accent: Object.keys(ACCENTS), font: [...LEGACY_FONTS] as string[] }
  for (const [k, list] of Object.entries(lists)) {
    if (!list.includes(String(s[k]))) throw new ActionError('invalid_body', `style.${k}: use ${list.join(', ')}`)
  }
  return { background: s.background, accent: s.accent, font: s.font } as CarouselStyle
}
function checkOptions(options: unknown): TemplateOptions {
  try {
    return parseTemplateOptions(options)
  } catch (e) {
    throw new ActionError('invalid_body', (e as Error).message)
  }
}

const isUnique = (e: unknown) => {
  const err = e as { code?: string; cause?: { code?: string } }
  return (err.cause?.code ?? err.code) === '23505'
}

/** Lista dentro de uma transação já aberta. */
export const listCarouselTemplatesTx = (tx: Tx, companyId: string) => visible(tx, companyId)

export async function listCarouselTemplates(deps: ActionDeps, ctx: RequestContext): Promise<CarouselTemplateOut[]> {
  return withUser(deps.sql, ctx.userId, (tx) => visible(tx, ctx.companyId))
}

/** Cria um template da company; com `fromTemplateId`, parte dele (duplicar). */
export async function createCarouselTemplate(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { name: string; base?: CarouselTemplate; style?: CarouselStyle; options?: unknown; fromTemplateId?: string },
): Promise<CarouselTemplateOut> {
  const name = checkName(a.name)
  try {
    return await withUser(deps.sql, ctx.userId, async (tx) => {
      const from = a.fromTemplateId ? await byId(tx, ctx.companyId, a.fromTemplateId) : null
      if (a.fromTemplateId && !from) throw new ActionError('not_found', 'fromTemplateId')
      const base = a.base !== undefined ? checkBase(a.base) : (from?.base ?? 'classico')
      const style = a.style !== undefined ? checkStyle(a.style) : (from?.style ?? DEFAULT_STYLE)
      const options = a.options !== undefined ? checkOptions(a.options) : (from?.options ?? {})
      const [row] = await tx
        .insert(T)
        .values({ companyId: ctx.companyId, name, base, style, options, createdBy: ctx.userId, updatedBy: ctx.userId })
        .returning()
      return outOf(row!)
    })
  } catch (e) {
    if (isUnique(e)) throw new ActionError('conflict', 'já existe um template com esse nome')
    throw e
  }
}

export async function updateCarouselTemplate(
  deps: ActionDeps,
  ctx: RequestContext,
  id: string,
  patch: Partial<{ name: string; base: CarouselTemplate; style: CarouselStyle; options: unknown }>,
): Promise<CarouselTemplateOut> {
  const set: Partial<typeof T.$inferInsert> = {}
  if (patch.name !== undefined) set.name = checkName(patch.name)
  if (patch.base !== undefined) set.base = checkBase(patch.base)
  if (patch.style !== undefined) set.style = checkStyle(patch.style)
  if (patch.options !== undefined) set.options = checkOptions(patch.options)
  if (Object.keys(set).length === 0) throw new ActionError('invalid_body', 'nada para mudar')
  try {
    return await withUser(deps.sql, ctx.userId, async (tx) => {
      await editable(tx, ctx.companyId, id)
      const [row] = await tx
        .update(T)
        .set({ ...set, updatedBy: ctx.userId })
        .where(and(eq(T.id, id), eq(T.companyId, ctx.companyId)))
        .returning()
      return outOf(row!)
    })
  } catch (e) {
    if (isUnique(e)) throw new ActionError('conflict', 'já existe um template com esse nome')
    throw e
  }
}

/** Apaga um template da company; os cards que usavam caem no padrão. Devolve quantos eram. */
export async function deleteCarouselTemplate(deps: ActionDeps, ctx: RequestContext, id: string): Promise<{ cards: number }> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    await editable(tx, ctx.companyId, id)
    const [c] = await tx
      .select({ n: dsql<number>`count(*)::int` })
      .from(schema.pipelineCard)
      .where(and(eq(schema.pipelineCard.companyId, ctx.companyId), eq(schema.pipelineCard.carouselTemplateId, id)))
    await tx.delete(T).where(and(eq(T.id, id), eq(T.companyId, ctx.companyId)))
    return { cards: c?.n ?? 0 }
  })
}

/** Marca o template padrão da company (um só). Do sistema não vira padrão. */
export async function setDefaultCarouselTemplate(deps: ActionDeps, ctx: RequestContext, id: string): Promise<void> {
  await withUser(deps.sql, ctx.userId, async (tx) => {
    const t = await byId(tx, ctx.companyId, id)
    if (!t) throw new ActionError('not_found')
    if (t.system) throw new ActionError('invalid_args', 'duplique o template do sistema para usar como padrão')
    await tx
      .update(T)
      .set({ isDefault: false, updatedBy: ctx.userId })
      .where(and(eq(T.companyId, ctx.companyId), eq(T.isDefault, true)))
    await tx
      .update(T)
      .set({ isDefault: true, updatedBy: ctx.userId })
      .where(and(eq(T.id, id), eq(T.companyId, ctx.companyId)))
  })
}

/** Template do card: o dele → o padrão da company → o Clássico do sistema. */
export async function resolveCardTemplate(tx: Tx, companyId: string, templateId: string | null): Promise<CarouselTemplateOut> {
  if (templateId) {
    const t = await byId(tx, companyId, templateId)
    if (t) return t
  }
  const [d] = await tx
    .select()
    .from(T)
    .where(and(eq(T.companyId, companyId), eq(T.isDefault, true)))
  if (d) return outOf(d)
  const sys = await byId(tx, companyId, SYSTEM_TEMPLATE_IDS.classico)
  if (!sys) throw new Error('template do sistema ausente (migration 20261025000300)')
  return sys
}

/**
 * Acha pelo id, pelos apelidos `classico`/`tweet` (sem caixa nem acento: "Tweet",
 * "Clássico") ou pelo nome. O apelido é a **base**, não o template do sistema: para não
 * perder as cores da company sem querer, ele fica com (1) o template atual do card, se
 * tiver essa base; (2) o padrão da company, se tiver; (3) o template da company com essa
 * base, se só houver um; (4) senão, o do sistema. Empate de nome: o da company vence.
 */
export async function findTemplateRef(
  tx: Tx,
  companyId: string,
  ref: string,
  o: { current?: CarouselTemplateOut } = {},
): Promise<CarouselTemplateOut> {
  const r = ref.trim()
  const all = await visible(tx, companyId)
  const byId = all.find((t) => t.id === r)
  if (byId) return byId
  const base = ALIASES[fold(r)]
  if (base) {
    const mine = all.filter((t) => !t.system && t.base === base)
    const def = all.find((t) => t.is_default)
    const hit =
      (o.current?.base === base ? o.current : undefined) ??
      (def?.base === base ? def : undefined) ??
      (mine.length === 1 ? mine[0] : undefined) ??
      all.find((t) => t.id === SYSTEM_TEMPLATE_IDS[base])
    if (hit) return hit
  }
  // Nome sem caixa nem acento; empate entre o da company e o do sistema: vence o da company.
  const named = all.filter((t) => fold(t.name) === fold(r)).sort((a, b) => Number(a.system) - Number(b.system))[0]
  if (!named) throw new ActionError('not_found', `template "${r}" não existe`, { options: all.map((t) => t.name) })
  return named
}

/** Minúsculas e sem acento: "Clássico", "CLASSICO" e "classico" são o mesmo apelido. */
const fold = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const ALIASES: Record<string, CarouselTemplate> = { classico: 'classico', tweet: 'tweet' }

/** Aplica um template ao card de slides (H): grava `carousel_template_id` e a atividade. */
export async function applyCarouselTemplate(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { cardId: string; template: string },
): Promise<{ template: CarouselTemplateOut }> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const card = await lockSlideCard(tx, ctx, a.cardId)
    const current = await resolveCardTemplate(tx, ctx.companyId, card.carouselTemplateId)
    const t = await findTemplateRef(tx, ctx.companyId, a.template, { current })
    await tx
      .update(schema.pipelineCard)
      .set({ carouselTemplateId: t.id })
      .where(and(eq(schema.pipelineCard.id, card.id), eq(schema.pipelineCard.companyId, ctx.companyId)))
    await logActivity(tx, ctx, { cardId: card.id, action: 'template_applied' })
    return { template: t }
  })
}
