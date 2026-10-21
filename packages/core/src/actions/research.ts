import { and, desc, eq, gt, inArray, lt, lte, asc } from 'drizzle-orm'
import { schema, withUser } from '@repo/db'
import type { RequestContext } from '../context.js'
import { ActionError, originOf, type ActionDeps } from './deps.js'

export type DailyResearchSource = {
  source: 'x' | 'reddit' | 'web' | 'github'
  url: string
  title: string | null
  author: string | null
  metrics: Record<string, number>
}

export type DailyResearch = {
  date: string
  /** A data pedida, quando não havia run nela e caiu na mais próxima. */
  requested_date: string | null
  run: {
    id: string
    created_at: string
    source_stats: Record<string, { count: number; error?: string }>
    evaluated_count: number
    skipped_repeats: number
  }
  ideas: {
    id: string
    rank: number
    title: string
    archetypes: number[]
    decision: 'make' | 'maybe'
    why: string
    angle: string
    sources: DailyResearchSource[]
  }[]
  also_noted: { title: string; skip_reason: string; sources: DailyResearchSource[] }[]
  previous_date: string | null
  next_date: string | null
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const SP = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })

/** Dia civil em São Paulo (`YYYY-MM-DD`): o "hoje" da pesquisa. (O `core` não importa `@repo/jobs`.) */
const saoPauloToday = () => SP.format(new Date())

function validDate(d: string): boolean {
  if (!DATE.test(d)) return false
  const t = new Date(`${d}T00:00:00Z`)
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d
}

/**
 * Dispara a pesquisa do dia da company do contexto. Se já há um job
 * `research_day` na fila ou rodando, devolve esse (duplo clique não cria dois).
 */
export async function runDailyResearch(
  deps: ActionDeps,
  ctx: RequestContext,
): Promise<{ jobId: string; alreadyRunning: boolean }> {
  const [active] = await withUser(deps.sql, ctx.userId, (tx) =>
    tx
      .select({ id: schema.job.id })
      .from(schema.job)
      .where(
        and(
          eq(schema.job.companyId, ctx.companyId),
          eq(schema.job.kind, 'research_day'),
          inArray(schema.job.status, ['queued', 'running']),
        ),
      )
      .orderBy(desc(schema.job.createdAt))
      .limit(1),
  )
  if (active) return { jobId: active.id, alreadyRunning: true }
  const { jobId } = await deps.jobs.enqueueResearch({ companyId: ctx.companyId, ...originOf(ctx) })
  return { jobId, alreadyRunning: false }
}

type Stored = { title: string; skip_reason: string; item_ids: string[] }

/**
 * Pesquisa de um dia da company do contexto (a run mais recente do dia). Sem
 * `date`, é hoje em São Paulo. Sem run no dia, cai na última anterior (ou, se
 * não houver, na mais próxima depois) e devolve a data pedida em
 * `requested_date`. `null` quando a company nunca teve uma run.
 */
export async function getDailyResearch(
  deps: ActionDeps,
  ctx: RequestContext,
  a: { date?: string } = {},
): Promise<DailyResearch | null> {
  if (a.date !== undefined && !validDate(a.date)) throw new ActionError('invalid_body', 'date deve ser YYYY-MM-DD')
  const requested = a.date ?? saoPauloToday()
  const run = schema.researchRun

  return withUser(deps.sql, ctx.userId, async (tx) => {
    const mine = eq(run.companyId, ctx.companyId)
    const latest = (...conds: ReturnType<typeof eq>[]) =>
      tx
        .select()
        .from(run)
        .where(and(mine, ...conds))
    let [row] = await latest(eq(run.runDate, requested)).orderBy(desc(run.createdAt)).limit(1)
    if (!row) [row] = await latest(lt(run.runDate, requested)).orderBy(desc(run.runDate), desc(run.createdAt)).limit(1)
    if (!row) [row] = await latest(gt(run.runDate, requested)).orderBy(asc(run.runDate), desc(run.createdAt)).limit(1)
    if (!row) return null

    const [prev] = await tx
      .select({ d: run.runDate })
      .from(run)
      .where(and(mine, lt(run.runDate, row.runDate)))
      .orderBy(desc(run.runDate))
      .limit(1)
    const [next] = await tx
      .select({ d: run.runDate })
      .from(run)
      .where(and(mine, gt(run.runDate, row.runDate)))
      .orderBy(asc(run.runDate))
      .limit(1)

    const ideas = await tx
      .select()
      .from(schema.researchIdea)
      .where(and(eq(schema.researchIdea.companyId, ctx.companyId), eq(schema.researchIdea.runId, row.id)))
      .orderBy(asc(schema.researchIdea.rank))
    const alsoNoted = (row.alsoNoted ?? []) as Stored[]

    const ids = [...new Set([...ideas.flatMap((i) => i.itemIds), ...alsoNoted.flatMap((n) => n.item_ids ?? [])])]
    const items = ids.length
      ? await tx
          .select()
          .from(schema.researchItem)
          .where(and(eq(schema.researchItem.companyId, ctx.companyId), inArray(schema.researchItem.id, ids)))
      : []
    const byId = new Map(items.map((i) => [i.id, i]))
    const sourcesOf = (itemIds: string[]): DailyResearchSource[] =>
      itemIds.flatMap((id) => {
        const i = byId.get(id)
        return i
          ? [{ source: i.source, url: i.url, title: i.title, author: i.author, metrics: i.metrics as Record<string, number> }]
          : []
      })

    return {
      date: row.runDate,
      requested_date: row.runDate === requested ? null : requested,
      run: {
        id: row.id,
        created_at: row.createdAt.toISOString(),
        source_stats: row.sourceStats as DailyResearch['run']['source_stats'],
        evaluated_count: row.evaluatedCount,
        skipped_repeats: row.skippedRepeats,
      },
      ideas: ideas.map((i) => ({
        id: i.id,
        rank: i.rank,
        title: i.title,
        archetypes: i.archetypes,
        decision: i.decision,
        why: i.why,
        angle: i.angle,
        sources: sourcesOf(i.itemIds),
      })),
      also_noted: alsoNoted.map((n) => ({ title: n.title, skip_reason: n.skip_reason, sources: sourcesOf(n.item_ids ?? []) })),
      previous_date: prev?.d ?? null,
      next_date: next?.d ?? null,
    }
  })
}
