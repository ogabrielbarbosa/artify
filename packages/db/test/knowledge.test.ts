import { randomUUID } from 'node:crypto'
import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, asAuthenticated, createTestUser, databaseUrl, deleteTestUsers } from '../src/testing.js'

type U = { userId: string; companyId: string }
let sql: Sql
let a: U
let b: U
const created: string[] = []

async function pgErrorOf(p: Promise<unknown>): Promise<string> {
  try {
    await p
  } catch (e) {
    const err = e as Error & { cause?: Error }
    return err.cause?.message ?? err.message
  }
  throw new Error('esperava erro, mas a consulta passou')
}

const insertAs = (u: U, o: { companyId?: string; status?: string; filePath?: string } = {}) => {
  const id = randomUUID()
  return withUser(sql, u.userId, (tx) =>
    tx.execute(dsql`insert into knowledge_item (id, company_id, input, url, file_path, origin, created_by${o.status ? dsql`, status` : dsql``})
      values (${id}, ${o.companyId ?? u.companyId}, 'url', 'https://exemplo.org/a.pdf', ${o.filePath ?? null}, 'web', ${u.userId}${
        o.status ? dsql`, ${o.status}` : dsql``
      })`),
  ).then(() => id)
}

const vec = (i: number) => `[${Array.from({ length: 1536 }, (_, k) => (k === i ? 1 : 0)).join(',')}]`

async function readyItem(companyId: string, sha: string, embedding?: string) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into knowledge_item (company_id, input, url, origin, status, content_sha256, title, embedding)
    values (${companyId}, 'url', 'https://exemplo.org', 'web', 'ready', ${sha}, 'T', ${embedding ?? null}::extensions.vector)
    returning id`
  return r!.id
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser()
  b = await createTestUser()
  created.push(a.userId, b.userId)
})

afterAll(async () => {
  await adminSql`delete from knowledge_file_trash where path like ${`${a.companyId}/%`} or path like ${`${b.companyId}/%`}`
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('knowledge_item', () => {
  it('app_user insere e lê na própria company; a outra company não vê nem apaga', async () => {
    const id = await insertAs(a)
    const mine = await withUser(sql, a.userId, (tx) => tx.execute(dsql`select id, status from knowledge_item where id = ${id}`))
    expect([...mine]).toEqual([{ id, status: 'processing' }])
    const other = await withUser(sql, b.userId, (tx) => tx.execute(dsql`select id from knowledge_item where id = ${id}`))
    expect([...other]).toEqual([])
    const del = await withUser(sql, b.userId, (tx) => tx.execute(dsql`delete from knowledge_item where id = ${id} returning id`))
    expect([...del]).toEqual([])
    expect(await pgErrorOf(insertAs(a, { companyId: b.companyId }))).toMatch(/row-level security/)
  })

  it('app_user não atualiza e não cria item pronto; authenticated não escreve', async () => {
    const id = await insertAs(a)
    expect(
      await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(dsql`update knowledge_item set status = 'ready' where id = ${id}`))),
    ).toMatch(/permission denied/)
    expect(await pgErrorOf(insertAs(a, { status: 'ready' }))).toMatch(/permission denied|row-level security/)
    expect(
      await pgErrorOf(
        asAuthenticated(adminSql, a.userId, (tx) =>
          tx`insert into knowledge_item (company_id, input, url, origin) values (${a.companyId}, 'url', 'https://x.org', 'web')`,
        ),
      ),
    ).toMatch(/permission denied/)
  })

  it('upload sem url é aceito; link sem url não', async () => {
    await adminSql`insert into knowledge_item (company_id, input, origin) values (${a.companyId}, 'upload', 'web')`
    expect(
      await pgErrorOf(adminSql`insert into knowledge_item (company_id, input, origin) values (${a.companyId}, 'url', 'web')`),
    ).toMatch(/check constraint/)
  })

  it('hash único por company entre os prontos', async () => {
    const sha = randomUUID()
    await readyItem(a.companyId, sha)
    expect(await pgErrorOf(readyItem(a.companyId, sha))).toMatch(/duplicate key/)
    await readyItem(b.companyId, sha)
  })

  it('apagar item com arquivo joga o caminho na lixeira', async () => {
    const path = `${a.companyId}/${randomUUID()}.pdf`
    const id = await insertAs(a, { filePath: path })
    await withUser(sql, a.userId, (tx) => tx.execute(dsql`delete from knowledge_item where id = ${id}`))
    const [t] = await adminSql<{ path: string }[]>`select path from knowledge_file_trash where path = ${path}`
    expect(t?.path).toBe(path)
  })

  it('search_knowledge ordena por similaridade e respeita a company', async () => {
    const near = await readyItem(a.companyId, randomUUID(), vec(0))
    const far = await readyItem(a.companyId, randomUUID(), vec(1))
    const otherCompany = await readyItem(b.companyId, randomUUID(), vec(0))
    const rows = await withUser(sql, a.userId, (tx) =>
      tx.execute<{ item_id: string; similarity: number }>(
        dsql`select item_id, similarity from public.search_knowledge(${a.companyId}::uuid, ${vec(0)}::extensions.vector, 10)`,
      ),
    )
    const ids = [...rows].map((r) => r.item_id)
    expect(ids.indexOf(near)).toBeLessThan(ids.indexOf(far))
    expect(ids).not.toContain(otherCompany)
    expect(Number([...rows][0]!.similarity)).toBeCloseTo(1)
    const cross = await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`select item_id from public.search_knowledge(${b.companyId}::uuid, ${vec(0)}::extensions.vector, 10)`),
    )
    expect([...cross]).toEqual([])
  })

  it('job aceita o kind collect_knowledge', async () => {
    await adminSql`insert into job (company_id, kind, origin) values (${a.companyId}, 'collect_knowledge', 'web')`
  })
})
