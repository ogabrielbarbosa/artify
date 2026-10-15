import { sql as dsql, type ExtractTablesWithRelations } from 'drizzle-orm'
import type { PgTransaction } from 'drizzle-orm/pg-core'
import { drizzle, type PostgresJsDatabase, type PostgresJsQueryResultHKT } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema/index.js'

type Schema = typeof schema

export type Sql = postgres.Sql
/** Drizzle sobre a transação aberta por `withUser`, rodando como `authenticated`. */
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

export function createSql(url: string): Sql {
  const sql = postgres(url)
  databaseFor(sql)
  return sql
}

/**
 * Roda `fn` numa transação como o usuário: claims do JWT + papel `authenticated`,
 * para que a RLS decida o que ele enxerga. Os dois `set_config` usam
 * `is_local = true`, então valem só até o fim da transação e não vazam para
 * a próxima consulta da mesma conexão do pool.
 */
export function withUser<T>(sql: Sql, userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const claims = JSON.stringify({ sub: userId, role: 'authenticated' })
  return databaseFor(sql).transaction(async (tx) => {
    await tx.execute(dsql`select set_config('request.jwt.claims', ${claims}, true)`)
    await tx.execute(dsql`select set_config('role', 'authenticated', true)`)
    return fn(tx)
  })
}
