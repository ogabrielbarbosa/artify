import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import type { ActionDeps, JobsPort } from '../../src/index.js'
import { makeCaller, type U } from './helpers.js'

let sql: Sql
const created: string[] = []
const vec = (i: number) => Array.from({ length: 1536 }, (_, k) => (k === i ? 1 : 0))
const ai = { embed: async () => vec(0) } as unknown as ActionDeps['ai']
const jobs = new Proxy({} as JobsPort, {
  get: (_t, name) =>
    name === 'enqueueCollectKnowledge'
      ? async (a: { companyId: string; itemId: string }) => {
          const [j] = await adminSql<{ id: string }[]>`
            insert into job (company_id, kind, origin) values (${a.companyId}, 'collect_knowledge', 'mcp') returning id`
          await adminSql`update knowledge_item set job_id = ${j!.id} where id = ${a.itemId}`
          return { jobId: j!.id }
        }
      : async () => ({ jobId: randomUUID() }),
})

beforeAll(() => {
  sql = createSql(databaseUrl)
})
afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

async function user(): Promise<U> {
  const u = await createTestUser()
  created.push(u.userId)
  return u
}

async function ready(u: U, title: string, content = 'Estudantes que dormiam menos de 6 horas tiveram notas 18% menores.') {
  const [r] = await adminSql<{ id: string }[]>`
    insert into knowledge_item (company_id, input, url, origin, status, kind, title, authors, year, venue, abstract, content, content_chars,
      content_sha256, embedding)
    values (${u.companyId}, 'url', 'https://scielo.br/a', 'web', 'ready', 'html', ${title}, ${['Ana Pereira']}, 2019, 'Rev Saúde Pública',
      'Resumo.', ${content}, ${content.length}, ${randomUUID()}, ${`[${vec(0).join(',')}]`}::extensions.vector)
    returning id`
  return r!.id
}

describe('tools da base de conhecimento', () => {
  it('add_knowledge_link cria e enfileira', async () => {
    const u = await user()
    const call = makeCaller(sql, jobs, ai)
    const res = await call('add_knowledge_link', { url: 'https://scielo.br/artigo' }, u)
    expect(res.isError).toBeFalsy()
    expect(res.structuredContent.item).toMatchObject({ status: 'processing', url: 'https://scielo.br/artigo' })
    expect(res.structuredContent.job_id).toBeTruthy()
    const bad = await call('add_knowledge_link', { url: 'ftp://x' }, u)
    expect(bad._meta.code).toBe('invalid_url')
  })

  it('list, search e get leem só a própria company', async () => {
    const u = await user()
    const other = await user()
    const id = await ready(u, 'Sono e desempenho')
    const call = makeCaller(sql, jobs, ai)

    const list = await call('list_knowledge', {}, u)
    expect((list.structuredContent.items as { id: string }[]).map((i) => i.id)).toEqual([id])
    expect(list.content[0].text).toContain('Sono e desempenho')

    const found = await call('search_knowledge', { query: 'sono' }, u)
    expect((found.structuredContent.items as { id: string; similarity: number }[])[0]).toMatchObject({ id })
    expect(found.content[0].text).toContain('Ana Pereira')

    const read = await call('get_knowledge_item', { id }, u)
    expect(read.structuredContent).toMatchObject({ id, content: expect.stringContaining('18% menores'), next_offset: null })

    expect((await call('get_knowledge_item', { id }, other))._meta.code).toBe('not_found')
    expect((await call('delete_knowledge_item', { id }, other))._meta.code).toBe('not_found')
    expect((await call('delete_knowledge_item', { id }, u)).isError).toBeFalsy()
  })

  it('search sem Gemini dá not_configured', async () => {
    const u = await user()
    const res = await makeCaller(sql, jobs)('search_knowledge', { query: 'sono' }, u)
    expect(res.isError).toBe(true)
    expect(res._meta.code).toBe('not_configured')
  })

  it('get_workspace conta a base', async () => {
    const u = await user()
    await ready(u, 'Um')
    await adminSql`insert into knowledge_item (company_id, input, url, origin) values (${u.companyId}, 'url', 'https://x.org', 'web')`
    const res = await makeCaller(sql, jobs, ai)('get_workspace', {}, u)
    expect(res.structuredContent.knowledge).toEqual({ ready: 1, processing: 1 })
    expect(res.content[0].text).toContain('Base de conhecimento: 1')
  })
})
