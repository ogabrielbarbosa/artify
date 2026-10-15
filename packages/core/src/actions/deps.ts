import type { Origin, Sql } from '@repo/db'
import type { RequestContext } from '../context.js'

/** Colunas de origem gravadas em tudo que a ação cria (linha de domínio e job). */
export type JobOrigin = { origin: Origin; originDetail: string | null; createdBy: string | null }

/**
 * O que o `core` precisa da fila. Implementado pelo `@repo/jobs` (conexão
 * privilegiada: linha de `job` + envio ao pg-boss numa transação) e ligado pelo
 * transporte (`apps/api`, `apps/mcp`); o `core` não importa `@repo/jobs`.
 */
export type JobsPort = {
  enqueueIngest(a: { companyId: string; accountId: string } & JobOrigin): Promise<{ jobId: string }>
  enqueueSync(a: { companyId: string; accountId: string } & JobOrigin): Promise<{ jobId: string }>
  enqueueAnalyzeUrl(a: { companyId: string; url: string } & JobOrigin): Promise<{ jobId: string }>
  enqueueRedditSync(a: { companyId: string } & JobOrigin): Promise<{ jobId: string }>
}

export type ActionDeps = { sql: Sql; jobs: JobsPort }

export type ActionErrorCode =
  | 'invalid_handle'
  | 'invalid_url'
  | 'invalid_subreddit'
  | 'account_exists'
  | 'subreddit_exists'
  | 'not_found'

/** Erro de regra que o transporte traduz (HTTP: `invalid_*` 400, `*_exists` 409, `not_found` 404). */
export class ActionError extends Error {
  readonly code: ActionErrorCode
  constructor(code: ActionErrorCode) {
    super(code)
    this.name = 'ActionError'
    this.code = code
  }
}

export const originOf = (ctx: RequestContext): JobOrigin => ({
  origin: ctx.origin,
  originDetail: ctx.originDetail,
  createdBy: ctx.userId,
})

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Id que não é uuid não existe: evita o erro de cast do Postgres. */
export const isUuid = (id: string) => UUID.test(id)

/** Violação de unique (23505), venha crua do postgres.js ou embrulhada pelo drizzle. */
export function isUniqueViolation(err: unknown): boolean {
  for (let e: unknown = err; e && typeof e === 'object'; e = (e as { cause?: unknown }).cause) {
    if ((e as { code?: unknown }).code === '23505') return true
  }
  return false
}
