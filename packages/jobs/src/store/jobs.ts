import { and, eq, ne, sql as dsql } from 'drizzle-orm'
import { createServiceDb, schema, type Sql } from '@repo/db'
import type { JobOrigin } from '../deps.js'

export type JobKind = (typeof schema.jobKinds)[number]

/** I — transições nunca mexem em job cancelado: um handler atrasado (retry, análise em voo) não o reabre. */
const open = (jobId: string) => and(eq(schema.job.id, jobId), ne(schema.job.status, 'canceled'))

/** I — checkpoint dos handlers: o job foi cancelado pela pessoa (`cancel_job`)? */
export async function isCanceled(sql: Sql, jobId: string): Promise<boolean> {
  const [row] = await sql<{ status: string }[]>`select status from public.job where id = ${jobId}`
  return row?.status === 'canceled'
}

export async function createJob(
  sql: Sql,
  a: { companyId: string; kind: JobKind; accountId?: string } & JobOrigin,
): Promise<string> {
  const [row] = await createServiceDb(sql)
    .insert(schema.job)
    .values({
      companyId: a.companyId,
      kind: a.kind,
      accountId: a.accountId ?? null,
      origin: a.origin,
      originDetail: a.originDetail,
      createdBy: a.createdBy,
    })
    .returning({ id: schema.job.id })
  return row!.id
}

/**
 * Marca o job como `running` com o `total` de itens que ele vai esperar
 * (`incrementProgress` fecha ao alcançar) e zera `progress` (num retry, a
 * contagem recomeça com o reenfileiramento). `total = 0` já fecha como `succeeded`.
 */
export async function startJob(sql: Sql, jobId: string, total: number): Promise<void> {
  const done = total === 0
  await createServiceDb(sql)
    .update(schema.job)
    .set({
      status: done ? 'succeeded' : 'running',
      total,
      progress: 0,
      startedAt: dsql`coalesce(${schema.job.startedAt}, now())`,
      finishedAt: done ? dsql`now()` : null,
      error: null,
    })
    .where(open(jobId))
}

/** Marca `running` sem `total` (jobs de uma etapa só, como `research_day`); num retry, limpa o erro. */
export async function markJobRunning(sql: Sql, jobId: string): Promise<void> {
  await createServiceDb(sql)
    .update(schema.job)
    .set({ status: 'running', startedAt: dsql`coalesce(${schema.job.startedAt}, now())`, finishedAt: null, error: null })
    .where(open(jobId))
}

/**
 * Fecha como `succeeded` sem mexer em `total`/`progress` (jobs sem contagem, como `sync_profile`).
 * `note`: o job deu certo mas não teve efeito (ex.: `canvas_image` com o card travado); vai para `error`.
 */
export async function finishJob(sql: Sql, jobId: string, note?: string): Promise<void> {
  await createServiceDb(sql)
    .update(schema.job)
    .set({
      status: 'succeeded',
      startedAt: dsql`coalesce(${schema.job.startedAt}, now())`,
      finishedAt: dsql`now()`,
      error: note ?? null,
    })
    .where(open(jobId))
}

export async function failJob(sql: Sql, jobId: string, error: string): Promise<void> {
  await createServiceDb(sql)
    .update(schema.job)
    .set({ status: 'failed', error, finishedAt: dsql`now()` })
    .where(open(jobId))
}

/** Atômico no banco (`increment_job_progress`): fecha o job quando `progress` alcança `total`. */
export async function incrementProgress(sql: Sql, jobId: string): Promise<void> {
  await createServiceDb(sql).execute(dsql`select public.increment_job_progress(${jobId}::uuid)`)
}
