import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, creatorFor, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { account, makeCaller, type U } from './helpers.js'

// Métricas oficiais do Instagram (C2): `get_post.official`, fonte em `snapshots` e
// `growth.points`, e `get_account_overview.official`/`followers_source`.

let sql: Sql
let call: ReturnType<typeof makeCaller>
let a: U
const created: string[] = []
let eu: string
let reel: string
let carrossel: string
let semOficial: string

async function post(companyId: string, accountId: string, daysAgo: number, format: 'reel' | 'carousel' = 'reel') {
  const code = `O${randomUUID().slice(0, 10)}`
  const [row] = await adminSql<{ id: string }[]>`
    insert into public.post (company_id, account_id, external_id, format, url, posted_at, views, likes, comments, analysis_status)
    values (${companyId}, ${accountId}, ${code}, ${format}::post_format, ${`https://www.instagram.com/p/${code}/`},
            now() - make_interval(days => ${daysAgo}), 100, 1, 1, 'done')
    returning id`
  return row!.id
}

type Off = { reach?: number; saves?: number; shares?: number; follows?: number; profile_visits?: number; avg_watch_ms?: number; total_watch_ms?: number; skip_rate?: number; views?: number }
async function officialSnap(companyId: string, postId: string, hours: number, o: Off) {
  await adminSql`
    insert into public.post_snapshot (company_id, post_id, captured_at, source, views, shares, reach, saves, follows, profile_visits,
      avg_watch_ms, total_watch_ms, skip_rate)
    select ${companyId}, id, posted_at + make_interval(hours => ${hours}), 'official', ${o.views ?? null}, ${o.shares ?? null},
      ${o.reach ?? null}, ${o.saves ?? null}, ${o.follows ?? null}, ${o.profile_visits ?? null}, ${o.avg_watch_ms ?? null},
      ${o.total_watch_ms ?? null}, ${o.skip_rate ?? null}
    from public.post where id = ${postId}`
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  call = makeCaller(sql)
  a = await createTestUser({ companyName: 'Oficial core' })
  created.push(a.userId)
  eu = await account(a.companyId, 'own', `oficial_eu_${a.userId.slice(0, 6)}`)
  reel = await post(a.companyId, eu, 10)
  await adminSql`
    insert into public.post_snapshot (company_id, post_id, captured_at, views)
    select ${a.companyId}, id, posted_at + interval '20 hours', 500 from public.post where id = ${reel}`
  await officialSnap(a.companyId, reel, 7 * 24 - 4, {
    views: 9000,
    reach: 8100,
    saves: 312,
    shares: 95,
    avg_watch_ms: 7412,
    total_watch_ms: 123456,
    skip_rate: 38.5,
  })
  carrossel = await post(a.companyId, eu, 8, 'carousel')
  await officialSnap(a.companyId, carrossel, 30, { reach: 3000, saves: 10, follows: 41, profile_visits: 260 })
  semOficial = await post(a.companyId, eu, 5)
  await adminSql`
    insert into public.account_snapshot (company_id, account_id, captured_at, followers, source) values
      (${a.companyId}, ${eu}, now() - interval '2 days', 1000, 'apify'),
      (${a.companyId}, ${eu}, now() - interval '1 hour', 1040, 'official')`
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('get_post.official', () => {
  it('reel: segundos assistidos, follows não exposto e linha no resumo', async () => {
    const res = await call('get_post', { post_id: reel }, a)
    expect(res.isError).toBeUndefined()
    const o = res.structuredContent.official as Record<string, unknown>
    expect(o).toMatchObject({
      views: 9000,
      reach: 8100,
      saves: 312,
      shares: 95,
      avg_watch_seconds: 7.4,
      total_watch_seconds: 123.5,
      skip_rate: 38.5,
      follows: null,
      follows_null_reason: 'not_exposed_by_platform',
      profile_visits_null_reason: 'not_exposed_by_platform',
    })
    expect(typeof o.captured_at).toBe('string')
    const text = res.content[0]!.text
    expect(text).toContain('Oficial (até 48h de atraso): alcance 8,1 mil, 312 salvamentos, 95 compartilhamentos, 7,4 s assistidos em média.')
  })

  it('carrossel: tempo assistido não exposto, follows numérico', async () => {
    const res = await call('get_post', { post_id: carrossel }, a)
    const o = res.structuredContent.official as Record<string, unknown>
    expect(o).toMatchObject({ follows: 41, profile_visits: 260, avg_watch_seconds: null, skip_rate_null_reason: 'not_exposed_by_platform' })
    expect(res.content[0]!.text).toContain('41 seguidores')
  })

  it('sem oficial: null e sem linha', async () => {
    const res = await call('get_post', { post_id: semOficial }, a)
    expect(res.structuredContent.official).toBeNull()
    expect(res.content[0]!.text).not.toContain('Oficial (')
  })

  it('snapshots e pontos da curva trazem a fonte', async () => {
    const res = await call('get_post', { post_id: reel }, a)
    const snaps = res.structuredContent.snapshots as Record<string, unknown>[]
    expect(snaps.map((s) => s.source)).toEqual(['apify', 'official'])
    expect(snaps[1]).toMatchObject({ reach: 8100, saves: 312, avg_watch_seconds: 7.4 })
    expect(snaps[0]).toMatchObject({ reach: null })
    const pts = (res.structuredContent.growth as { points: { day: number; source: string | null }[] }).points
    expect(pts.find((p) => p.day === 1)!.source).toBe('apify')
    expect(pts.find((p) => p.day === 7)!.source).toBe('official')
    expect(pts.find((p) => p.day === 3)!.source).toBeNull()
  })
})

describe('get_account_overview.official', () => {
  it('conta própria do Instagram com oficial: resumo e fonte dos seguidores', async () => {
    const res = await call('get_account_overview', { account: eu }, a)
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent.official).toMatchObject({
      posts_with_data: 2,
      reach: 11100,
      saves: 322,
      follows: 41,
      median_reach: 5550,
      median_avg_watch_seconds: 7.4,
    })
    expect(res.structuredContent.followers_source).toBe('official')
    expect(res.content[0]!.text).toContain('Instagram oficial (até 48h de atraso), 2 posts: alcance 11,1 mil, 322 salvamentos')
  })

  it('rival com snapshot oficial semeado: official null', async () => {
    const rival = await account(a.companyId, 'rival', `oficial_rival_${a.userId.slice(0, 6)}`)
    const p = await post(a.companyId, rival, 4)
    await officialSnap(a.companyId, p, 30, { reach: 10 })
    const res = await call('get_account_overview', { account: rival }, a)
    expect(res.structuredContent.official).toBeNull()
    expect(res.structuredContent.followers_source).toBeNull()
  })

  it('LinkedIn: official null, followers_source apify', async () => {
    const creatorId = await creatorFor(a.companyId, 'own')
    const [li] = await adminSql<{ id: string }[]>`
      insert into public.account (company_id, creator_id, kind, platform, handle, origin)
      values (${a.companyId}, ${creatorId}, 'own', 'linkedin', ${`li-oficial-${a.userId.slice(0, 6)}`}, 'web') returning id`
    await adminSql`insert into public.account_snapshot (company_id, account_id, captured_at, followers) values (${a.companyId}, ${li!.id}, now() - interval '1 day', 50)`
    const res = await call('get_account_overview', { account: li!.id }, a)
    expect(res.structuredContent.official).toBeNull()
    expect(res.structuredContent.followers_source).toBe('apify')
  })
})
