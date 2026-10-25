import { sql as dsql } from 'drizzle-orm'
import { z } from 'zod'
import { withUser, type Sql } from '@repo/db'
import { ActionError, isUuid } from '../../actions/deps.js'
import { cancelJob } from '../../actions/jobs.js'
import type { ToolDef } from '../define.js'
import { toSaoPauloIso } from '../format.js'

const JobStatus = z.enum(['queued', 'running', 'succeeded', 'failed', 'canceled'])

const GetJobInput = z.object({
  job_id: z.string().min(1).describe('Id do job (devolvido por `add_account`, `sync_account` etc.).'),
  wait_seconds: z
    .number()
    .int()
    .min(0)
    .max(60)
    .optional()
    .describe(
      '0–60. Com mais de 0, segura a resposta até o job terminar (`succeeded`/`failed`) ou o tempo acabar ' +
        '(o servidor espera no máximo 45 s).',
    ),
})
const GetJobOutput = z.object({
  id: z.string(),
  kind: z.string(),
  status: JobStatus,
  progress: z.number().int(),
  total: z.number().int().nullable(),
  error: z.string().nullable(),
  account_id: z.string().nullable(),
  account_handle: z.string().nullable(),
  created_at: z.string(),
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
})
type JobOutput = z.infer<typeof GetJobOutput>

const POLL_MS = 1000

/**
 * Teto da espera do `get_job`, abaixo do timeout padrão de 60 s dos clientes do
 * SDK: `wait_seconds` aceita até 60, mas a resposta volta em no máximo 45 s.
 */
export const MAX_JOB_WAIT_MS = 45_000

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Uma leitura do job em transação própria e curta (nunca segura uma conexão durante a espera). */
async function readJob(sql: Sql, userId: string, companyId: string, jobId: string): Promise<JobOutput> {
  return withUser(sql, userId, async (tx) => {
    const [j] = await tx.execute<{
      id: string
      kind: string
      status: z.infer<typeof JobStatus>
      progress: number
      total: number | null
      error: string | null
      account_id: string | null
      account_handle: string | null
      created_at: Date | string
      started_at: Date | string | null
      finished_at: Date | string | null
    }>(dsql`
      select j.id, j.kind, j.status, j.progress, j.total, j.error, j.account_id, a.handle as account_handle,
        j.created_at, j.started_at, j.finished_at
      from public.job j
      left join public.account a on a.id = j.account_id and a.company_id = j.company_id
      where j.id = ${jobId}::uuid and j.company_id = ${companyId}::uuid`)
    if (!j) throw new ActionError('not_found')
    return {
      ...j,
      created_at: toSaoPauloIso(j.created_at)!,
      started_at: toSaoPauloIso(j.started_at),
      finished_at: toSaoPauloIso(j.finished_at),
    }
  })
}

const done = (s: JobOutput['status']) => s === 'succeeded' || s === 'failed' || s === 'canceled'

/** Relógio e teto injetáveis (testes); o padrão é o relógio real e `MAX_JOB_WAIT_MS`. */
export type GetJobOptions = { maxWaitMs?: number; now?: () => number; sleep?: (ms: number) => Promise<void> }

export function createGetJobTool(opts: GetJobOptions = {}): ToolDef<typeof GetJobInput, typeof GetJobOutput> {
  const maxWaitMs = opts.maxWaitMs ?? MAX_JOB_WAIT_MS
  const now = opts.now ?? Date.now
  const sleep = opts.sleep ?? realSleep
  return {
    name: 'get_job',
    title: 'Acompanhar um job',
    description:
      'Use para acompanhar uma coleta ou análise em andamento (o `job_id` vem de `add_account`, `sync_account`, ' +
      '`analyze_post_url` ou `reanalyze_post`): status, progresso, total, erro e conta. Com ' +
      '`wait_seconds` (0–60) a resposta só volta quando o job termina (concluído, com falha ou cancelado) ou o tempo acaba (o servidor espera no ' +
      'máximo 45 s), então prefira `wait_seconds: 60` a chamar em loop; se ainda estiver em andamento, chame de novo.',
    input: GetJobInput,
    output: GetJobOutput,
    annotations: { readOnlyHint: true, idempotentHint: true },
    async handler(ctx, args, tc) {
      // Inexistente, alheio ou id inválido: not_found já na primeira leitura, sem esperar.
      if (!isUuid(args.job_id)) throw new ActionError('not_found')
      const id = args.job_id.toLowerCase()
      const wait = Math.min((args.wait_seconds ?? 0) * 1000, maxWaitMs)
      const deadline = now() + wait
      let job = await readJob(tc.deps.sql, ctx.userId, ctx.companyId, id)
      while (!done(job.status) && now() < deadline) {
        await sleep(Math.min(POLL_MS, Math.max(0, deadline - now())))
        job = await readJob(tc.deps.sql, ctx.userId, ctx.companyId, id)
      }

      const of = job.account_handle ? ` de @${job.account_handle}` : ''
      const progress = job.total !== null ? `${job.progress}/${job.total}` : `${job.progress}`
      let line: string
      if (job.status === 'succeeded') line = `Job ${job.kind}${of} concluído (${progress}).`
      else if (job.status === 'failed') line = `Job ${job.kind}${of} falhou: ${job.error ?? 'sem detalhe'}.`
      else if (job.status === 'canceled') line = `Job ${job.kind}${of} cancelado (${progress}).`
      else {
        line = `Job ${job.kind}${of} ainda ${job.status === 'queued' ? 'na fila' : 'em andamento'} (${progress})`
        line += wait > 0 ? '; chame `get_job` de novo.' : '. Use `wait_seconds: 60` para esperar o fim.'
      }
      return { summary: line, data: job }
    },
  }
}

export const getJobTool = createGetJobTool()

// I — coletas: cancelar
const CancelJobInput = z.object({
  job_id: z.string().min(1).describe('Id do job (de `get_job`, `add_account`, `sync_account`, `run_daily_research` etc.).'),
})
const CancelJobOutput = z.object({ id: z.string(), status: z.literal('canceled') })

export const cancelJobTool: ToolDef<typeof CancelJobInput, typeof CancelJobOutput> = {
  name: 'cancel_job',
  title: 'Cancelar uma coleta',
  description:
    'Use para parar uma coleta na fila ou em andamento (coleta de conta, sync, perfil, post por link, comentários ou a ' +
    'pesquisa do dia). Confirme com a pessoa antes. O que já foi trazido fica; os posts sem análise ficam pendentes ' +
    '(reanalise com `reanalyze_post`). Não cancela publicação: para isso, `cancel_publication`.',
  input: CancelJobInput,
  output: CancelJobOutput,
  annotations: { destructiveHint: false, idempotentHint: false },
  async handler(ctx, args, tc) {
    const data = await cancelJob(tc.deps, ctx, args.job_id)
    return { summary: 'Coleta cancelada. O que já veio fica; posts sem análise ficam pendentes.', data }
  },
}
