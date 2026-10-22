import { and, desc, eq, gte, isNotNull, lte } from 'drizzle-orm'
import { createServiceDb, schema, type Sql } from '@repo/db'
import { RESEARCH_DEDUP_DAYS } from '../config.js'
import { addDays } from './dates.js'
import type { ResearchBusiness, ResearchContext } from './types.js'

const MAX_TOPICS = 30
/** Caracteres de cada brief que entram nos prompts. */
const BRIEF_MAX = 2000

/**
 * Passos 0 e 1 da skill: quem é a pessoa (nicho, contas próprias, temas dos
 * posts analisados) e o que já foi sugerido nos últimos dias (dedupe).
 * `null` = sem nicho, sem bio e sem tópicos: não há o que pesquisar.
 */
export async function loadResearchContext(sql: Sql, companyId: string, today: string): Promise<ResearchContext | null> {
  const db = createServiceDb(sql)
  const [co] = await db.select({ niche: schema.company.niche }).from(schema.company).where(eq(schema.company.id, companyId))
  const [bp] = await db.select().from(schema.businessProfile).where(eq(schema.businessProfile.companyId, companyId))
  const accounts = await db
    .select({
      platform: schema.account.platform,
      displayName: schema.account.displayName,
      bio: schema.account.bio,
      category: schema.account.category,
    })
    .from(schema.account)
    .where(and(eq(schema.account.companyId, companyId), eq(schema.account.kind, 'own')))
  const analyses = await db
    .select({ postId: schema.postAnalysis.postId, topic: schema.postAnalysis.topic, summary: schema.postAnalysis.topicSummary })
    .from(schema.postAnalysis)
    .innerJoin(schema.post, eq(schema.post.id, schema.postAnalysis.postId))
    .innerJoin(schema.account, eq(schema.account.id, schema.post.accountId))
    .where(and(eq(schema.postAnalysis.companyId, companyId), eq(schema.account.kind, 'own'), isNotNull(schema.postAnalysis.topic)))
    .orderBy(desc(schema.post.postedAt), desc(schema.postAnalysis.createdAt))
  const recent = await db
    .select({ title: schema.researchIdea.title })
    .from(schema.researchIdea)
    .innerJoin(schema.researchRun, eq(schema.researchRun.id, schema.researchIdea.runId))
    .where(
      and(
        eq(schema.researchIdea.companyId, companyId),
        gte(schema.researchRun.runDate, addDays(today, -RESEARCH_DEDUP_DAYS)),
        lte(schema.researchRun.runDate, addDays(today, -1)),
      ),
    )

  const briefRows = await db
    .selectDistinctOn([schema.contentBrief.platform], { platform: schema.contentBrief.platform, body: schema.contentBrief.body })
    .from(schema.contentBrief)
    .where(eq(schema.contentBrief.companyId, companyId))
    .orderBy(schema.contentBrief.platform, desc(schema.contentBrief.createdAt))

  const business: ResearchBusiness | null = bp
    ? {
        whatYouDo: bp.whatYouDo?.trim() || null,
        audience: bp.audience?.trim() || null,
        pains: bp.pains,
        desires: bp.desires,
        pillars: bp.pillars,
        goals: bp.goals,
        neverDo: bp.neverDo,
      }
    : null
  // Linha existente mas toda vazia = não informado.
  const hasBusiness =
    !!business &&
    (!!business.whatYouDo ||
      !!business.audience ||
      [business.pains, business.desires, business.pillars, business.goals, business.neverDo].some((l) => l.length > 0))
  const niche = co?.niche?.trim() || null
  // `post_analysis` é versionado por modelo: um post pode aparecer duas vezes. Vale a análise mais recente (a 1ª da ordenação).
  const latest = new Map<string, (typeof analyses)[number]>()
  for (const a of analyses) if (!latest.has(a.postId)) latest.set(a.postId, a)
  const topics = [...latest.values()].slice(0, MAX_TOPICS).map((a) => (a.summary?.trim() ? `${a.topic}: ${a.summary}` : a.topic!))
  if (!niche && topics.length === 0 && !accounts.some((a) => a.bio?.trim())) return null
  return {
    niche,
    accounts,
    topics,
    recentIdeaTitles: [...new Set(recent.map((r) => r.title))],
    business: hasBusiness ? business : null,
    briefs: briefRows.map((b) => ({ platform: b.platform, body: b.body.slice(0, BRIEF_MAX) })),
  }
}
