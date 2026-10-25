import type { Sql } from '@repo/db'

const SCHEMA_NAME = /^[a-z_][a-z0-9_]*$/

/**
 * I — cancela um job na fila ou rodando (spec §4.2). `cancel_job` fecha a linha de `job` (atômico; já
 * fechado → `{ canceled: false }`) e, no pg-boss, cancela o que ainda não começou: o envio da própria
 * fila do kind e os `analyze_post` daquele job (`data.jobId`). O que está rodando segue e para no
 * próximo checkpoint (`isCanceled`). Sem o schema do pg-boss (api que nunca subiu workers), só a linha.
 */
export async function cancelJob(
  sql: Sql,
  a: { jobId: string; canceledBy: string | null },
  opts: { bossSchema?: string } = {},
): Promise<{ canceled: boolean }> {
  const [row] = await sql<{ id: string | null; kind: string | null }[]>`
    select id, kind from public.cancel_job(${a.jobId}::uuid, ${a.canceledBy}::uuid)`
  if (!row?.id || !row.kind) return { canceled: false }

  const schema = opts.bossSchema ?? 'pgboss'
  if (!SCHEMA_NAME.test(schema)) throw new Error(`cancelJob: schema do pg-boss inválido: ${schema}`)
  const [t] = await sql<{ t: string | null }[]>`select to_regclass(${`${schema}.job`})::text as t`
  if (t?.t) {
    await sql.unsafe(
      `update ${schema}.job set state = 'cancelled', completed_on = now()
       where name = any($1::text[]) and data->>'jobId' = $2 and state in ('created', 'retry')`,
      [[row.kind, 'analyze_post'], a.jobId] as never[],
    )
  }
  return { canceled: true }
}
