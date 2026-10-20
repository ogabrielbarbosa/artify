import { readFileSync } from 'node:fs'
import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, asAuthenticated, createTestUser, creatorFor, databaseUrl, deleteTestUsers } from '../src/testing.js'

type Seeded = { userId: string; companyId: string; runId: string; itemId: string; ideaId: string }

let sql: Sql
let a: Seeded
let b: Seeded
const created: string[] = []

/** Mensagem do erro do Postgres; o drizzle embrulha o erro original em `cause`. */
async function pgErrorOf(p: Promise<unknown>): Promise<string> {
  try {
    await p
  } catch (e) {
    const err = e as Error & { cause?: Error }
    return err.cause?.message ?? err.message
  }
  throw new Error('esperava erro, mas a consulta passou')
}

async function seed(name: string): Promise<Seeded> {
  const u = await createTestUser({ companyName: name })
  created.push(u.userId)
  const [run] = await adminSql`
    insert into research_run (company_id, run_date, plan, source_stats, evaluated_count, model, origin)
    values (${u.companyId}, '2026-10-20', '{}', '{}', 1, 'gemini-teste', 'automation') returning id`
  const [item] = await adminSql`
    insert into research_item (company_id, run_id, source, url, title)
    values (${u.companyId}, ${run!.id}, 'x', 'https://x.com/a/status/1', 't') returning id`
  const [idea] = await adminSql`
    insert into research_idea (company_id, run_id, rank, title, archetypes, decision, why, angle, item_ids)
    values (${u.companyId}, ${run!.id}, 1, 'ideia', '{1,2}', 'make', 'porque', 'ângulo', ${[item!.id]}::uuid[])
    returning id`
  return { ...u, runId: run!.id, itemId: item!.id, ideaId: idea!.id }
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await seed('Pesquisa A')
  b = await seed('Pesquisa B')
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

const TABLES = ['research_run', 'research_item', 'research_idea'] as const

describe('pesquisa do dia', () => {
  it.each(TABLES)('company A não lê %s da company B', async (table) => {
    const rows = await asAuthenticated(adminSql, a.userId, (tx) =>
      tx.unsafe(`select company_id from ${table}`),
    )
    expect(rows.length).toBe(1)
    expect(rows.every((r) => r.company_id === a.companyId)).toBe(true)
  })

  it.each(TABLES)('app_user lê só a própria company em %s', async (table) => {
    const rows = await withUser(sql, a.userId, (tx) =>
      tx.execute<{ company_id: string }>(dsql`select company_id from ${dsql.identifier(table)}`),
    )
    expect(rows.length).toBe(1)
    expect(rows[0]!.company_id).toBe(a.companyId)
  })

  it('app_user não escreve em research_*', async () => {
    const inserts = [
      dsql`insert into research_run (company_id, run_date, plan, source_stats, evaluated_count, model, origin)
        values (${a.companyId}, '2026-10-21', '{}', '{}', 0, 'm', 'web')`,
      dsql`insert into research_item (company_id, run_id, source, url) values (${a.companyId}, ${a.runId}, 'web', 'https://x.com')`,
      dsql`insert into research_idea (company_id, run_id, rank, title, archetypes, decision, why, angle, item_ids)
        values (${a.companyId}, ${a.runId}, 2, 't', '{1}', 'maybe', 'w', 'a', '{}')`,
    ]
    for (const q of inserts) {
      const msg = await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(q)))
      expect(msg).toMatch(/permission denied|row-level security/)
    }
    for (const t of TABLES) {
      const msg = await pgErrorOf(
        withUser(sql, a.userId, (tx) => tx.execute(dsql`delete from ${dsql.identifier(t)}`)),
      )
      expect(msg).toMatch(/permission denied|row-level security/)
    }
  })

  it('pipeline_card aceita uma fonte só', async () => {
    const creator = await creatorFor(a.companyId, 'own')
    const [account] = await adminSql`
      insert into account (company_id, creator_id, kind, platform, handle, origin)
      values (${a.companyId}, ${creator}, 'own', 'instagram', ${`res_${a.userId.slice(0, 8)}`}, 'web') returning id`
    const [p] = await adminSql`
      insert into post (company_id, account_id, platform, external_id, format, url)
      values (${a.companyId}, ${account!.id}, 'instagram', 'p_research2', 'reel', 'https://i.com/p2') returning id`
    const msg = await pgErrorOf(
      adminSql`insert into pipeline_card (company_id, title, source_post_id, source_research_idea_id, origin)
        values (${a.companyId}, 'x', ${p!.id}, ${a.ideaId}, 'web')`,
    )
    expect(msg).toMatch(/pipeline_card_single_source/)
    const [ok] = await adminSql`
      insert into pipeline_card (company_id, title, source_type, source_research_idea_id, origin)
      values (${a.companyId}, 'x', 'research', ${a.ideaId}, 'web') returning id`
    expect(ok!.id).toBeTruthy()
  })

  it('card de uma ideia de outra company é rejeitado', async () => {
    const msg = await pgErrorOf(
      adminSql`insert into pipeline_card (company_id, title, source_research_idea_id, origin)
        values (${a.companyId}, 'x', ${b.ideaId}, 'web')`,
    )
    expect(msg).toMatch(/foreign key/)
  })

  it('apagar a ideia zera a fonte do card', async () => {
    const [idea] = await adminSql`
      insert into research_idea (company_id, run_id, rank, title, archetypes, decision, why, angle, item_ids)
      values (${a.companyId}, ${a.runId}, 5, 't', '{1}', 'maybe', 'w', 'a', '{}') returning id`
    const [card] = await adminSql`
      insert into pipeline_card (company_id, title, source_type, source_research_idea_id, origin)
      values (${a.companyId}, 'y', 'research', ${idea!.id}, 'web') returning id`
    await adminSql`delete from research_idea where id = ${idea!.id}`
    const [after] = await adminSql`select source_research_idea_id, company_id from pipeline_card where id = ${card!.id}`
    expect(after!.source_research_idea_id).toBeNull()
    expect(after!.company_id).toBe(a.companyId)
  })

  it('research_idea.rank é único por run', async () => {
    const msg = await pgErrorOf(
      adminSql`insert into research_idea (company_id, run_id, rank, title, archetypes, decision, why, angle, item_ids)
        values (${a.companyId}, ${a.runId}, 1, 'outra', '{1}', 'maybe', 'w', 'a', '{}')`,
    )
    expect(msg).toMatch(/duplicate key/)
  })

  it('job aceita research_day e ainda aceita sync_reddit', async () => {
    for (const kind of ['research_day', 'sync_reddit']) {
      const [j] = await adminSql`
        insert into job (company_id, kind, origin) values (${a.companyId}, ${kind}, 'automation') returning id`
      expect(j!.id).toBeTruthy()
    }
    const msg = await pgErrorOf(
      adminSql`insert into job (company_id, kind, origin) values (${a.companyId}, 'nope', 'automation')`,
    )
    expect(msg).toMatch(/job_kind_check/)
  })

  it('um job só grava uma run (job_id único), mas várias runs sem job convivem', async () => {
    const [j] = await adminSql`
      insert into job (company_id, kind, origin) values (${a.companyId}, 'research_day', 'automation') returning id`
    const insertRun = (jobId: string | null) => adminSql`
      insert into research_run (company_id, job_id, run_date, plan, source_stats, evaluated_count, model, origin)
      values (${a.companyId}, ${jobId}, '2026-10-21', '{}', '{}', 0, 'gemini-teste', 'automation')`
    await insertRun(j!.id)
    expect(await pgErrorOf(insertRun(j!.id))).toMatch(/research_run_job_id_key/)
    await insertRun(null)
    await insertRun(null)
  })

  it('a migration fecha os sync_reddit em fila ou rodando, sem tocar nos outros', async () => {
    const migration = readFileSync(
      new URL('../../../supabase/migrations/20261020000001_pesquisa_do_dia.sql', import.meta.url),
      'utf8',
    )
    const stmt = migration.match(/update public\.job[^;]*sync_reddit[^;]*;/)![0].replace(/;$/, '')
    const [c] = await adminSql`select id from company where id = ${a.companyId}`
    const ids: Record<string, string> = {}
    for (const [kind, status] of [
      ['sync_reddit', 'queued'],
      ['sync_reddit', 'running'],
      ['sync_reddit', 'succeeded'],
      ['research_day', 'queued'],
    ]) {
      const [j] = await adminSql`
        insert into job (company_id, kind, status, origin) values (${c!.id}, ${kind!}, ${status!}::job_status, 'automation') returning id`
      ids[`${kind}/${status}`] = j!.id
    }
    await adminSql.unsafe(`${stmt} and company_id = '${a.companyId}'`)
    const rows = await adminSql`select id, status, error from job where id in ${adminSql(Object.values(ids))}`
    const by = (k: string) => rows.find((r) => r.id === ids[k])!
    expect(by('sync_reddit/queued')).toMatchObject({ status: 'failed', error: 'sync_reddit removido' })
    expect(by('sync_reddit/running')).toMatchObject({ status: 'failed', error: 'sync_reddit removido' })
    expect(by('sync_reddit/succeeded').status).toBe('succeeded')
    expect(by('research_day/queued').status).toBe('queued')
  })
})
