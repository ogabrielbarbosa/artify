import { and, desc, eq } from 'drizzle-orm'
import { createServiceDb, schema, type Platform } from '@repo/db'
import { BRIEF_MANUAL_GRACE_DAYS, BRIEF_MIN_POSTS, BRIEF_WINDOW_DAYS } from '../config.js'
import type { JobDeps } from '../deps.js'
import { aggregateBrief } from '../brief/aggregate.js'
import { draftBrief } from '../brief/draft.js'
import { eligibleBriefCompanies, loadBriefPosts } from '../brief/eligible.js'
import { briefFingerprint } from '../brief/fingerprint.js'
import { renderBrief } from '../brief/render.js'
import { loadResearchBusiness } from '../research/business.js'

export type WeeklyBriefData = { companyId: string }

const PLATFORMS: Platform[] = ['instagram', 'linkedin']
const DAY_MS = 86_400_000

/**
 * Cron de segunda: um `weekly_brief_company` por company com posts próprios
 * medidos o bastante numa rede. Uma company que falha ao enfileirar vai para
 * o log e não impede as outras (como o `dailyResearch`).
 */
export async function weeklyBrief(deps: JobDeps): Promise<void> {
  const companies = await eligibleBriefCompanies(deps.sql, deps.now())
  for (const companyId of companies) {
    try {
      await deps.enqueue('weekly_brief_company', { companyId })
    } catch (err) {
      console.error(`weeklyBrief: falhou ao enfileirar a company ${companyId}`, err)
    }
  }
}

/**
 * Brief automático de cada rede da company, em sequência. Pula a rede sem
 * posts suficientes, com o mesmo fingerprint do último brief (nada mudou) ou
 * com brief manual de menos de 7 dias. Cada rede grava sozinha: num retry, a que
 * já gravou cai no "mesmo fingerprint". Erro do Gemini lança (retry do pg-boss).
 */
export async function weeklyBriefCompany(deps: JobDeps, data: WeeklyBriefData): Promise<void> {
  const now = deps.now()
  const db = createServiceDb(deps.sql)
  let business: Awaited<ReturnType<typeof loadResearchBusiness>> | undefined
  for (const platform of PLATFORMS) {
    const input = await loadBriefPosts(deps.sql, data.companyId, platform, now)
    if (input.posts.length < BRIEF_MIN_POSTS) continue
    const fingerprint = briefFingerprint(input.posts)

    const b = schema.contentBrief
    const [latest] = await db
      .select({ origin: b.origin, inputFingerprint: b.inputFingerprint, createdAt: b.createdAt })
      .from(b)
      .where(and(eq(b.companyId, data.companyId), eq(b.platform, platform)))
      .orderBy(desc(b.createdAt))
      .limit(1)
    if (latest?.inputFingerprint === fingerprint) continue
    if (latest && latest.origin !== 'automation' && latest.createdAt.getTime() > now.getTime() - BRIEF_MANUAL_GRACE_DAYS * DAY_MS) {
      continue
    }

    const aggregates = aggregateBrief(input)
    business ??= await loadResearchBusiness(deps.sql, data.companyId)
    const draft = await draftBrief(deps.ai, { platform, business, aggregates })
    const body = renderBrief(platform, aggregates, draft, now)
    await db.insert(b).values({
      companyId: data.companyId,
      platform,
      body,
      periodDays: BRIEF_WINDOW_DAYS,
      origin: 'automation',
      originDetail: 'weekly_brief',
      createdBy: null,
      inputFingerprint: fingerprint,
    })
  }
}
