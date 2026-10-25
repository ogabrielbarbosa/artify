import { eq, sql as dsql } from 'drizzle-orm'
import { createServiceDb, schema, type Sql } from '@repo/db'
import type { JobOrigin } from '../deps.js'
import type { ResearchEvaluation } from './evaluate.js'
import type { CollectedItem, SourceStats } from './types.js'

/**
 * Passo 5 da skill: grava run, itens e ideias numa transação só (nada de
 * `research_*` existe antes disto). Refs viram ids dos itens gravados; o
 * `rank` é contíguo a partir de 1. Reprocessar o mesmo job (retry depois de
 * gravar) troca a run anterior em vez de duplicar. I — job cancelado → `null`, sem gravar: o lock da
 * linha do job ordena com o `cancel_job`, que também a atualiza.
 */
export async function saveResearchRun(
  sql: Sql,
  a: {
    companyId: string
    jobId: string
    runDate: string
    plan: unknown
    stats: SourceStats
    items: CollectedItem[]
    evaluation: ResearchEvaluation
    model: string
  } & JobOrigin,
): Promise<{ runId: string } | null> {
  return createServiceDb(sql).transaction(async (tx) => {
    const [job] = await tx.execute<{ status: string }>(dsql`select status from public.job where id = ${a.jobId} for update`)
    if (job?.status === 'canceled') return null
    await tx.delete(schema.researchRun).where(eq(schema.researchRun.jobId, a.jobId))
    const [run] = await tx
      .insert(schema.researchRun)
      .values({
        companyId: a.companyId,
        jobId: a.jobId,
        runDate: a.runDate,
        plan: a.plan,
        sourceStats: a.stats,
        evaluatedCount: a.items.length,
        skippedRepeats: a.evaluation.skipped_repeats,
        model: a.model,
        origin: a.origin,
        originDetail: a.originDetail,
        createdBy: a.createdBy,
      })
      .returning({ id: schema.researchRun.id })
    const runId = run!.id

    const idByRef = new Map<string, string>()
    if (a.items.length > 0) {
      const rows = await tx
        .insert(schema.researchItem)
        .values(
          a.items.map((it) => ({
            companyId: a.companyId,
            runId,
            source: it.source,
            url: it.url,
            title: it.title,
            body: it.body,
            author: it.author,
            metrics: it.metrics,
            publishedAt: it.publishedAt,
          })),
        )
        .returning({ id: schema.researchItem.id })
      // `returning` do insert em lote volta na ordem dos valores.
      a.items.forEach((it, i) => idByRef.set(it.ref, rows[i]!.id))
    }
    const ids = (refs: string[]) => refs.flatMap((r) => (idByRef.has(r) ? [idByRef.get(r)!] : []))

    const ideas = a.evaluation.ideas
      .map((i) => ({ ...i, itemIds: ids(i.refs) }))
      .filter((i) => i.itemIds.length > 0)
    if (ideas.length > 0) {
      await tx.insert(schema.researchIdea).values(
        ideas.map((i, idx) => ({
          companyId: a.companyId,
          runId,
          rank: idx + 1,
          title: i.title,
          archetypes: i.archetypes,
          decision: i.decision,
          why: i.why,
          angle: i.angle,
          itemIds: i.itemIds,
        })),
      )
    }
    await tx
      .update(schema.researchRun)
      .set({ alsoNoted: a.evaluation.also_noted.map((n) => ({ title: n.title, skip_reason: n.skip_reason, item_ids: ids(n.refs) })) })
      .where(eq(schema.researchRun.id, runId))
    return { runId }
  })
}
