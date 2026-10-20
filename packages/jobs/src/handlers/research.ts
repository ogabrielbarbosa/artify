import type { JobDeps, JobOrigin } from '../deps.js'
import { evaluateResearch, type ResearchEvaluation } from '../research/evaluate.js'
import { collectSources } from '../research/collect.js'
import { loadResearchContext } from '../research/context.js'
import { saoPauloDate } from '../research/dates.js'
import { planResearch } from '../research/plan.js'
import { saveResearchRun } from '../research/store.js'
import type { ResearchSource } from '../research/types.js'
import { failJob, finishJob, markJobRunning } from '../store/jobs.js'

export type ResearchJobData = { companyId: string; jobId: string } & JobOrigin

const EMPTY_EVALUATION: ResearchEvaluation = { ideas: [], also_noted: [], skipped_repeats: 0 }

/**
 * Pesquisa do dia de uma company: contexto → plano → coleta → avaliação →
 * gravação. Nada vai para `research_*` antes da gravação final (uma transação),
 * então um retry do pg-boss recomeça limpo. Sem contexto, o job falha sem
 * lançar (não adianta tentar de novo); erro do Gemini e `all_sources_failed` lançam.
 */
export async function researchDay(deps: JobDeps, data: ResearchJobData): Promise<void> {
  await markJobRunning(deps.sql, data.jobId)
  const today = saoPauloDate(deps.now())

  const ctx = await loadResearchContext(deps.sql, data.companyId, today)
  if (!ctx) {
    await failJob(deps.sql, data.jobId, 'no_context')
    return
  }

  const plan = await planResearch(deps.ai, ctx, today)
  const { items, stats } = await collectSources(deps, plan, today)
  if ((Object.keys(stats) as ResearchSource[]).every((s) => stats[s].error !== undefined)) {
    throw new Error('all_sources_failed')
  }

  const evaluation = items.length > 0 ? await evaluateResearch(deps.ai, ctx, items) : EMPTY_EVALUATION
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
