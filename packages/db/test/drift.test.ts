import { is } from 'drizzle-orm'
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core'
import { afterAll, describe, expect, it } from 'vitest'
import { schema } from '../src/index.js'
import { adminSql } from '../src/testing.js'

// A migration é a fonte da verdade; o Drizzle só descreve. Este teste pega o
// Drizzle desatualizado (coluna a mais ou a menos, tabela esquecida).

const tables = (Object.values(schema) as unknown[])
  .filter((v): v is PgTable => is(v, PgTable))
  .map((t) => getTableConfig(t))

afterAll(async () => {
  await adminSql.end()
})

describe('drift Drizzle × banco', () => {
  it.each(tables.map((t) => [t.name, t] as const))('%s: colunas batem', async (name, config) => {
    const rows = await adminSql<{ column_name: string }[]>`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = ${name}`
    const dbCols = rows.map((r) => r.column_name)
    const drizzleCols = config.columns.map((c) => c.name)
    expect(dbCols.length).toBeGreaterThan(0)
    expect(drizzleCols.sort()).toEqual(dbCols.sort())
  })

  it('toda tabela de public existe no Drizzle', async () => {
    const rows = await adminSql<{ relname: string }[]>`
      select c.relname from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')`
    const known = new Set(tables.map((t) => t.name))
    const dbTablesNotInDrizzle = rows.map((r) => r.relname).filter((n) => !known.has(n))
    expect(dbTablesNotInDrizzle).toEqual([])
  })
})
