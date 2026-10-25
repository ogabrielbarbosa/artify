import { and, eq, inArray, notExists, or, sql as dsql } from 'drizzle-orm'
import { createServiceDb, schema } from '@repo/db'
import type { JobDeps, JobOrigin } from '../deps.js'
import { enqueueResearch } from '../enqueue.js'
import { evaluateResearch, type ResearchEvaluation } from '../research/evaluate.js'
import { collectSources } from '../research/collect.js'
import { loadResearchContext } from '../research/context.js'
import { saoPauloDate } from '../research/dates.js'
import { planResearch } from '../research/plan.js'
import { saveResearchRun } from '../research/store.js'
import type { ResearchSource } from '../research/types.js'
import { failJob, finishJob, isCanceled, markJobRunning } from '../store/jobs.js'

export type ResearchJobData = { companyId: string; jobId: string } & JobOrigin

const EMPTY_EVALUATION: ResearchEvaluation = { ideas: [], also_noted: [], skipped_repeats: 0 }

/**
 * Pesquisa do dia de uma company: contexto → plano → coleta → avaliação →
 * gravação. Nada vai para `research_*` antes da gravação final (uma transação),
 * então um retry do pg-boss recomeça limpo. Sem contexto, o job falha sem
 * lançar (não adianta tentar de novo); erro do Gemini e `all_sources_failed` lançam.
 */
export async function researchDay(deps: JobDeps, data: ResearchJobData): Promise<void> {
  // I — cancelado entre as etapas: não grava `research_run` (o que já existir fica como está).
  const canceled = () => isCanceled(deps.sql, data.jobId)
  if (await canceled()) return
  await markJobRunning(deps.sql, data.jobId)
  const today = saoPauloDate(deps.now())

  const ctx = await loadResearchContext(deps.sql, data.companyId, today)
  if (!ctx) {
    await failJob(deps.sql, data.jobId, 'no_context')
    return
  }

  const plan = await planResearch(deps.ai, ctx, today)
  if (await canceled()) return
  const { items, stats } = await collectSources(deps, plan, today)
  if (await canceled()) return
  if ((Object.keys(stats) as ResearchSource[]).every((s) => stats[s].error !== undefined)) {
    throw new Error('all_sources_failed')
  }

  const evaluation = items.length > 0 ? await evaluateResearch(deps.ai, ctx, items) : EMPTY_EVALUATION
  if (await canceled()) return
  await saveResearchRun(deps.sql, {
    companyId: data.companyId,
    jobId: data.jobId,
    runDate: today,
    plan,
    stats,
    items,
    evaluation,
    model: deps.ai.analysisModel,
    origin: data.origin,
    originDetail: data.originDetail,
    createdBy: data.createdBy,
  })
  await finishJob(deps.sql, data.jobId)
}

const DAILY_RESEARCH_ORIGIN: JobOrigin = { origin: 'automation', originDetail: 'daily_research', createdBy: null }

/**
 * Um `research_day` por company com o que o `loadResearchContext` aceita (nicho,
 * bio de conta `own` ou post próprio analisado com tema) e sem outro
 * `research_day` na fila ou rodando (um "Pesquisar agora" perto das 4h não
 * duplica). Cada company é enfileirada à parte (job + envio atômicos): uma que
 * falha é registrada no log e não impede as outras.
 */
export async function dailyResearch(deps: JobDeps): Promise<void> {
  const companies = await createServiceDb(deps.sql)
    .select({ id: schema.company.id })
    .from(schema.company)
    .where(
      and(
        or(
          dsql`btrim(coalesce(${schema.company.niche}, '')) <> ''`,
          dsql`exists (
            select 1 from ${schema.account} a
            where a.company_id = ${schema.company.id} and a.kind = 'own' and btrim(coalesce(a.bio, '')) <> ''
          )`,
          dsql`exists (
            select 1 from ${schema.postAnalysis} pa
            join ${schema.post} p on p.id = pa.post_id
            join ${schema.account} a on a.id = p.account_id
            where pa.company_id = ${schema.company.id} and a.kind = 'own' and pa.topic is not null
          )`,
        ),
        notExists(
          createServiceDb(deps.sql)
            .select({ one: dsql`1` })
            .from(schema.job)
            .where(
              and(
                eq(schema.job.companyId, schema.company.id),
                eq(schema.job.kind, 'research_day'),
                inArray(schema.job.status, ['queued', 'running']),
              ),
            ),
        ),
      ),
    )

  for (const c of companies) {
    try {
      await enqueueResearch(deps, { companyId: c.id, ...DAILY_RESEARCH_ORIGIN })
    } catch (err) {
      console.error(`dailyResearch: falhou ao enfileirar a company ${c.id}`, err)
    }
  }
}
