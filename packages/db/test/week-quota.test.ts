import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, asAuthenticated, createTestUser, creatorFor, databaseUrl, deleteTestUsers } from '../src/testing.js'
import { sql as dsql } from 'drizzle-orm'

type Quota = { week_start: string; week_end: string; target: number | null; planned: number; published: number }

let sql: Sql
const created: string[] = []
/** Segunda 00:00 da semana corrente em São Paulo, como instante UTC (lido do próprio banco). */
let monday: Date

const H = 3_600_000
const DAY = 24 * H

beforeAll(async () => {
  sql = createSql(databaseUrl)
  const [r] = await adminSql<{ m: Date }[]>`
    select (date_trunc('week', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo') as m`
  monday = new Date(r!.m)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

async function company() {
  const u = await createTestUser({ companyName: 'Cota' })
  created.push(u.userId)
  return u
}

async function card(companyId: string, a: { plannedFor?: Date | null; status?: string; postedAt?: Date } = {}) {
  let postId: string | null = null
  if (a.postedAt) {
    const creatorId = await creatorFor(companyId, 'own')
    const [acc] = await adminSql<{ id: string }[]>`
      insert into account (company_id, creator_id, kind, platform, handle, origin)
      values (${companyId}, ${creatorId}, 'own', 'instagram', ${`cota${Math.random().toString(36).slice(2, 8)}`}, 'web')
      on conflict do nothing returning id`
    const accountId =
      acc?.id ??
      (await adminSql<{ id: string }[]>`select id from account where company_id = ${companyId} and kind = 'own' limit 1`)[0]!.id
    const [p] = await adminSql<{ id: string }[]>`
      insert into post (company_id, account_id, platform, external_id, format, posted_at)
      values (${companyId}, ${accountId}, 'instagram', ${`p${Math.random()}`}, 'reel', ${a.postedAt}) returning id`
    postId = p!.id
  }
  await adminSql`
    insert into pipeline_card (company_id, title, origin, status, planned_for, published_post_id)
    values (${companyId}, 'c', 'web', ${a.status ?? 'idea'}::public.card_status, ${a.plannedFor ?? null}, ${postId})`
}

async function quota(userId: string, companyId: string): Promise<Quota> {
  const rows = await withUser(sql, userId, (tx) =>
    tx.execute<Quota>(dsql`select * from public.week_quota(${companyId}::uuid)`),
  )
  return [...rows][0]!
}

const ymd = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })

describe('week_quota', () => {
  it('semana de segunda a domingo (São Paulo)', async () => {
    const u = await company()
    const q = await quota(u.userId, u.companyId)
    expect(q.week_start).toBe(ymd(monday))
    expect(q.week_end).toBe(ymd(new Date(monday.getTime() + 6 * DAY)))
    expect(new Date(`${q.week_start}T12:00:00Z`).getUTCDay()).toBe(1)
  })

  it('limites de domingo/segunda em São Paulo', async () => {
    const u = await company()
    await card(u.companyId, { plannedFor: new Date(monday.getTime() + 6 * DAY + 23.5 * H) }) // domingo 23:30 desta semana
    await card(u.companyId, { plannedFor: new Date(monday.getTime() + 7 * DAY + (10 / 60) * H) }) // segunda seguinte 00:10
    await card(u.companyId, { plannedFor: new Date(monday.getTime() + (10 / 60) * H) }) // segunda 00:10 desta semana
    await card(u.companyId, { plannedFor: new Date(monday.getTime() - 0.5 * H) }) // domingo anterior 23:30
    await card(u.companyId, { plannedFor: null })
    const q = await quota(u.userId, u.companyId)
    expect(q.planned).toBe(2)
    expect(q.published).toBe(0)
  })

  it('publicado conta em published (por posted_at ou planned_for), não em planned', async () => {
    const u = await company()
    const thisWeek = new Date(monday.getTime() + DAY)
    const lastWeek = new Date(monday.getTime() - 3 * DAY)
    await card(u.companyId, { status: 'published', plannedFor: thisWeek })
    await card(u.companyId, { status: 'published', plannedFor: lastWeek, postedAt: thisWeek })
    await card(u.companyId, { status: 'published', plannedFor: thisWeek, postedAt: lastWeek })
    await card(u.companyId, { status: 'published' })
    const q = await quota(u.userId, u.companyId)
    expect(q.published).toBe(2)
    expect(q.planned).toBe(0)
  })

  it('meta = piso de weekly_videos; sem perfil, nula', async () => {
    const u = await company()
    expect((await quota(u.userId, u.companyId)).target).toBeNull()
    const cases: [string, number][] = [
      ['1', 1],
      ['2-3', 2],
      ['4-6', 4],
      ['daily', 7],
    ]
    await adminSql`insert into business_profile (company_id) values (${u.companyId})`
    expect((await quota(u.userId, u.companyId)).target).toBeNull()
    for (const [wv, n] of cases) {
      await adminSql`update business_profile set weekly_videos = ${wv} where company_id = ${u.companyId}`
      expect((await quota(u.userId, u.companyId)).target).toBe(n)
    }
  })

  it('company de outro usuário → zeros e meta nula; authenticated também lê', async () => {
    const u = await company()
    const other = await company()
    await adminSql`insert into business_profile (company_id, weekly_videos) values (${u.companyId}, 'daily')`
    await card(u.companyId, { plannedFor: new Date(monday.getTime() + DAY) })
    const q = await quota(other.userId, u.companyId)
    expect(q).toMatchObject({ target: null, planned: 0, published: 0 })
    const [mine] = await asAuthenticated(adminSql, u.userId, (tx) =>
      tx.unsafe(`select * from public.week_quota('${u.companyId}')`),
    )
    expect(mine).toMatchObject({ target: 7, planned: 1, published: 0 })
  })
})
