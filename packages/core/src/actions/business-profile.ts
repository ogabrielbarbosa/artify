import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { schema, withUser, type Tx } from '@repo/db'
import type { RequestContext } from '../context.js'
import {
  BusinessProfilePatch,
  EMPTY_BUSINESS_PROFILE,
  normalizePatch,
  type BusinessProfile,
} from '../business-profile.js'
import { ActionError, originOf, type ActionDeps } from './deps.js'

/** Chave do patch (snake_case) → propriedade do Drizzle (camelCase). `niche` fica em `company`. */
const COLS = {
  what_you_do: 'whatYouDo',
  market: 'market',
  offers: 'offers',
  cta_kind: 'ctaKind',
  cta_detail: 'ctaDetail',
  publish_platforms: 'publishPlatforms',
  tools: 'tools',
  audience: 'audience',
  pains: 'pains',
  desires: 'desires',
  pillars: 'pillars',
  tones: 'tones',
  goals: 'goals',
  always_do: 'alwaysDo',
  never_do: 'neverDo',
  stage: 'stage',
  weekly_videos: 'weeklyVideos',
  current_situation: 'currentSituation',
  story: 'story',
} as const

/** Lê o perfil de negócio dentro de uma transação já aberta (`withUser`); sem linha, o perfil vazio com o nicho. */
export async function readBusinessProfile(tx: Tx, companyId: string): Promise<BusinessProfile> {
  const [c] = await tx
    .select({ niche: schema.company.niche })
    .from(schema.company)
    .where(eq(schema.company.id, companyId))
  const [row] = await tx
    .select()
    .from(schema.businessProfile)
    .where(eq(schema.businessProfile.companyId, companyId))
  const niche = c?.niche ?? null
  if (!row) return { ...EMPTY_BUSINESS_PROFILE, niche }
  const out: Record<string, unknown> = {
    niche,
    updated_at: row.updatedAt.toISOString(),
    voice_guide: row.voiceGuide,
    voice_guide_source: row.voiceGuideSource,
    voice_guide_updated_at: row.voiceGuideUpdatedAt?.toISOString() ?? null,
  }
  for (const [snake, camel] of Object.entries(COLS)) out[snake] = row[camel]
  return out as BusinessProfile
}

/** Perfil de negócio da company do contexto; sem linha, devolve o perfil vazio (com o nicho da company). */
export async function getBusinessProfile(deps: ActionDeps, ctx: RequestContext): Promise<BusinessProfile> {
  return withUser(deps.sql, ctx.userId, (tx) => readBusinessProfile(tx, ctx.companyId))
}

/**
 * Grava só as chaves enviadas. `niche` vai para `company`; o resto, para
 * `business_profile` (upsert por company). Patch inválido ou vazio → `invalid_body`.
 */
export async function updateBusinessProfile(
  deps: ActionDeps,
  ctx: RequestContext,
  patch: BusinessProfilePatch,
): Promise<BusinessProfile> {
  const parsed = BusinessProfilePatch.safeParse(patch)
  if (!parsed.success) throw new ActionError('invalid_body', parsed.error.issues[0]?.message ?? 'patch inválido')
  const clean = normalizePatch(parsed.data)
  if (Object.keys(clean).length === 0) throw new ActionError('invalid_body', 'nada para alterar')

  const { niche, ...rest } = clean as Record<string, unknown>
  const values: Record<string, unknown> = {}
  for (const [snake, camel] of Object.entries(COLS)) if (snake in rest) values[camel] = rest[snake]
  // Guia de voz: a fonte nunca vem do cliente. Texto = editado pela pessoa; `null` = volta ao automático.
  if ('voice_guide' in rest) {
    values.voiceGuide = rest.voice_guide
    values.voiceGuideSource = rest.voice_guide === null ? null : 'manual'
    values.voiceGuideUpdatedAt = sql`now()`
  }

  return withUser(deps.sql, ctx.userId, async (tx) => {
    if (niche !== undefined) {
      const updated = await tx
        .update(schema.company)
        .set({ niche: niche as string | null })
        .where(eq(schema.company.id, ctx.companyId))
        .returning({ id: schema.company.id })
      if (updated.length === 0) throw new ActionError('not_found')
    }
    if (Object.keys(values).length > 0) {
      const meta = { updatedAt: sql`now()`, updatedBy: ctx.userId }
      await tx
        .insert(schema.businessProfile)
        .values({ companyId: ctx.companyId, ...values, ...meta })
        .onConflictDoUpdate({ target: schema.businessProfile.companyId, set: { ...values, ...meta } })
    }
    return readBusinessProfile(tx, ctx.companyId)
  })
}

/**
 * "Gerar de novo" o guia de voz: volta a fonte para `auto` (cria a linha do perfil se faltar, sem mexer em
 * `updated_at`/`updated_by`, que são da pessoa) e enfileira o job `voice_guide` forçado.
 */
export async function regenerateVoiceGuide(deps: ActionDeps, ctx: RequestContext): Promise<{ jobId: string }> {
  const running = await withUser(deps.sql, ctx.userId, async (tx) => {
    // Já há um guia sendo gerado: devolve o mesmo job (o envio repetido seria descartado pela fila e o
    // job novo ficaria `queued` para sempre).
    const [active] = await tx
      .select({ id: schema.job.id })
      .from(schema.job)
      .where(
        and(
          eq(schema.job.companyId, ctx.companyId),
          eq(schema.job.kind, 'voice_guide'),
          inArray(schema.job.status, ['queued', 'running']),
        ),
      )
      .orderBy(desc(schema.job.createdAt))
      .limit(1)
    if (active) return active.id
    // Fonte `auto` só com texto: sem guia ela fica nula (nada de "automático" sem guia).
    await tx
      .insert(schema.businessProfile)
      .values({ companyId: ctx.companyId })
      .onConflictDoUpdate({
        target: schema.businessProfile.companyId,
        set: {
          voiceGuideSource: sql`case when ${schema.businessProfile.voiceGuide} is null then null else 'auto' end`,
        },
      })
    return null
  })
  if (running) return { jobId: running }
  return deps.jobs.enqueueVoiceGuide({ companyId: ctx.companyId, ...originOf(ctx) })
}
