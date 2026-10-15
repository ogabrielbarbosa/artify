import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { makeCaller, type U } from './helpers.js'

let sql: Sql
let call: ReturnType<typeof makeCaller>
let a: U
let b: U
let subA: string
let subA2: string
const created: string[] = []

async function rp(companyId: string, subId: string, title: string, hoursAgo: number, score: number | null, body: string | null = null) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into public.reddit_post (company_id, subreddit_id, external_id, title, body, score, num_comments, url, posted_at)
    values (${companyId}, ${subId}, ${randomUUID()}, ${title}, ${body}, ${score}, 7, 'https://reddit.com/x', now() - make_interval(hours => ${hoursAgo}))
    returning id`
  return r!.id
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  call = makeCaller(sql)
  a = await createTestUser({ companyName: 'Reddit A' })
  b = await createTestUser({ companyName: `Reddit B ${randomUUID().slice(0, 6)}` })
  created.push(a.userId, b.userId)
  const [s1] = await adminSql<{ id: string }[]>`insert into public.subreddit (company_id, name, origin) values (${a.companyId}, 'marketing', 'web') returning id`
  const [s2] = await adminSql<{ id: string }[]>`insert into public.subreddit (company_id, name, origin) values (${a.companyId}, 'entrepreneur', 'web') returning id`
  const [s3] = await adminSql<{ id: string }[]>`insert into public.subreddit (company_id, name, origin) values (${b.companyId}, 'marketing', 'web') returning id`
  subA = s1!.id
  subA2 = s2!.id
  await rp(a.companyId, subA, 'Longo', 2, 500, 'x'.repeat(450))
  await rp(a.companyId, subA, 'Curto', 5, 40, 'corpo curto')
  await rp(a.companyId, subA, 'Sem corpo', 8, null)
  await rp(a.companyId, subA, 'Ontem', 30, 900)
  await rp(a.companyId, subA2, 'Outro sub', 3, 10)
  await rp(b.companyId, s3!.id, 'Do B', 1, 9999)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('list_reddit_posts', () => {
  it('corta o trecho em 300 caracteres e respeita since (padrão 24 h)', async () => {
    const res = await call('list_reddit_posts', {}, a)
    expect(res.isError).toBeUndefined()
    const posts = res.structuredContent.posts as Record<string, any>[]
    expect(posts.map((p) => p.title)).toEqual(['Longo', 'Outro sub', 'Curto', 'Sem corpo'])
    expect(posts[0]!.snippet).toHaveLength(300)
    expect(posts[0]!).toMatchObject({ subreddit: 'marketing', score: 500, score_null_reason: null, num_comments: 7 })
    expect(posts[0]!.posted_at).toMatch(/-03:00$/)
    expect(posts[1]!.snippet).toBeNull()
    expect(posts[2]!.snippet).toBe('corpo curto')
    expect(posts[3]!).toMatchObject({ score: null, score_null_reason: 'not_provided' })

    const wide = await call('list_reddit_posts', { since: new Date(Date.now() - 48 * 3600e3).toISOString() }, a)
    expect((wide.structuredContent.posts as unknown[]).length).toBe(5)
  })

  it('filtra por subreddit (nome com r/ ou id) e min_score', async () => {
    const byName = await call('list_reddit_posts', { subreddit: 'r/Marketing' }, a)
    expect((byName.structuredContent.posts as { title: string }[]).map((p) => p.title)).toEqual(['Longo', 'Curto', 'Sem corpo'])
    const byId = await call('list_reddit_posts', { subreddit: subA2 }, a)
    expect((byId.structuredContent.posts as { title: string }[]).map((p) => p.title)).toEqual(['Outro sub'])
    const min = await call('list_reddit_posts', { min_score: 100 }, a)
    expect((min.structuredContent.posts as { title: string }[]).map((p) => p.title)).toEqual(['Longo'])
  })

  it('pagina com cursor e rejeita cursor inválido', async () => {
    const p1 = await call('list_reddit_posts', { limit: 2 }, a)
    expect((p1.structuredContent.posts as { title: string }[]).map((p) => p.title)).toEqual(['Longo', 'Outro sub'])
    const cur = p1.structuredContent.next_cursor as string
    expect(cur).toBeTruthy()
    const p2 = await call('list_reddit_posts', { limit: 2, cursor: cur }, a)
    expect((p2.structuredContent.posts as { title: string }[]).map((p) => p.title)).toEqual(['Curto', 'Sem corpo'])
    expect(p2.structuredContent.next_cursor).toBeNull()
    const bad = await call('list_reddit_posts', { cursor: Buffer.from(JSON.stringify({ t: 'x', id: 'y' })).toString('base64url') }, a)
    expect(bad.structuredContent.code).toBe('invalid_body')
  })

  it('subreddit de outra company → not_found; nunca devolve post de B', async () => {
    const res = await call('list_reddit_posts', { subreddit: 'r/marketing' }, b)
    expect((res.structuredContent.posts as { title: string }[]).map((p) => p.title)).toEqual(['Do B'])
    const foreign = await call('list_reddit_posts', { subreddit: subA }, b)
    expect(foreign.structuredContent.code).toBe('not_found')
  })
})
