import { sql as dsql, type ExtractTablesWithRelations } from 'drizzle-orm'
import type { PgTransaction } from 'drizzle-orm/pg-core'
import { drizzle, type PostgresJsDatabase, type PostgresJsQueryResultHKT } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema/index.js'

type Schema = typeof schema

export type Sql = postgres.Sql
/** Transação crua do postgres.js (`sql.begin`), sem drizzle: só `packages/jobs`, para gravar job e envio ao pg-boss juntos. */
export type TxSql = postgres.TransactionSql
/** Drizzle sobre a transação aberta por `withUser`, rodando como `app_user`. */
export type Tx = PgTransaction<PostgresJsQueryResultHKT, Schema, ExtractTablesWithRelations<Schema>>

// O drizzle não aceita o `TransactionSql` do postgres.js (falta `options`), então
// a transação é aberta pelo drizzle, que por baixo chama `sql.begin`. Ao ser
// criado, o drizzle troca os parsers de data/json do client por "transparentes";
// por isso a instância é criada uma vez por client, já no `createSql`, e o
// comportamento das consultas cruas não muda depois da primeira `withUser`.
const databases = new WeakMap<Sql, PostgresJsDatabase<Schema>>()

function databaseFor(sql: Sql): PostgresJsDatabase<Schema> {
  let db = databases.get(sql)
  if (!db) {
    db = drizzle(sql, { schema })
    databases.set(sql, db)
  }
  return db
}

/** Opções do postgres.js repassadas ao client (ex.: `prepare`, `max`). */
export type SqlOptions = postgres.Options<Record<string, postgres.PostgresType>>

/**
 * Client do postgres.js com o drizzle já acoplado. Na nuvem, use o session pooler
 * do Supabase; no transaction pooler (porta 6543) passe `{ prepare: false }`.
 *
 * Atenção: como o drizzle é acoplado aqui, consultas cruas (template do
 * postgres.js) feitas com este client devolvem timestamp/date e json/jsonb como
 * string, não como `Date`/objeto.
 */
export function createSql(url: string, opts: SqlOptions = {}): Sql {
  const sql = postgres(url, opts)
  databaseFor(sql)
  return sql
}

/**
 * Drizzle sobre a conexão privilegiada (ignora a RLS). Só `packages/jobs`
 * (workers e `enqueue*`) e testes; casos de uso do `core` usam `withUser`.
 */
export function createServiceDb(sql: Sql): PostgresJsDatabase<Schema> {
  return databaseFor(sql)
}

/**
 * Roda `fn` numa transação como o usuário: claims do JWT (role `authenticated`,
 * como o PostgREST) e papel `app_user`, o único que escreve como usuário, para
 * que a RLS decida o que ele enxerga e altera. As policies usam
 * `current_profile_id()`, que lê essas claims. Os dois `set_config` usam
 * `is_local = true`, então valem só até o fim da transação e não vazam para a
 * próxima consulta da mesma conexão do pool.
 */
export function withUser<T>(sql: Sql, userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const claims = JSON.stringify({ sub: userId, role: 'authenticated' })
  return databaseFor(sql).transaction(async (tx) => {
    await tx.execute(dsql`select set_config('request.jwt.claims', ${claims}, true)`)
    await tx.execute(dsql`select set_config('role', 'app_user', true)`)
    return fn(tx)
  })
}
