import { and, desc, eq } from 'drizzle-orm'
import { schema, withUser, type Origin, type Platform } from '@repo/db'
import { ActionError, originOf, type ActionDeps } from './deps.js'
import type { RequestContext } from '../context.js'

export const BRIEF_MAX_CHARS = 20_000
const PLATFORMS: readonly Platform[] = ['instagram', 'linkedin']

export type ContentBrief = {
  platform: Platform
  body: string
  periodDays: number | null
  createdAt: Date
  /** `automation` + `weekly_brief` = brief semanal automático (A — ciclo de aprendizado). */
  origin: Origin
  originDetail: string | null
}

/** Grava uma versão nova do brief de desempenho da rede (nunca sobrescreve). */
export async function saveContentBrief(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { platform: Platform; body: string; periodDays?: number },
): Promise<ContentBrief> {
  if (!PLATFORMS.includes(a.platform)) throw new ActionError('invalid_body', 'platform inválida')
  const body = typeof a.body === 'string' ? a.body.trim() : ''
  if (!body) throw new ActionError('invalid_body', 'body vazio')
  if (body.length > BRIEF_MAX_CHARS) throw new ActionError('invalid_body', `body: no máximo ${BRIEF_MAX_CHARS} caracteres`)
  if (a.periodDays !== undefined && !(Number.isInteger(a.periodDays) && a.periodDays >= 1 && a.periodDays <= 365)) {
    throw new ActionError('invalid_body', 'period_days: de 1 a 365')
  }
  const [row] = await withUser(deps.sql, ctx.userId, (tx) =>
    tx
      .insert(schema.contentBrief)
      .values({ companyId: ctx.companyId, platform: a.platform, body, periodDays: a.periodDays ?? null, ...originOf(ctx) })
      .returning(),
  )
  return {
    platform: row!.platform,
    body: row!.body,
    periodDays: row!.periodDays,
    createdAt: row!.createdAt,
    origin: row!.origin,
    originDetail: row!.originDetail,
  }
}

/** O brief mais recente de cada rede (ou só de `platform`), na ordem das redes. */
export async function getContentBriefs(deps: ActionDeps, ctx: RequestContext, platform?: Platform): Promise<ContentBrief[]> {
  const b = schema.contentBrief
  const rows = await withUser(deps.sql, ctx.userId, (tx) =>
    tx
      .selectDistinctOn([b.platform], {
        platform: b.platform,
        body: b.body,
        periodDays: b.periodDays,
        createdAt: b.createdAt,
        origin: b.origin,
        originDetail: b.originDetail,
      })
      .from(b)
      .where(and(eq(b.companyId, ctx.companyId), ...(platform ? [eq(b.platform, platform)] : [])))
      .orderBy(b.platform, desc(b.createdAt)),
  )
  return rows
}
