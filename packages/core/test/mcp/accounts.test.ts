import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers, makePlatformAdmin, creatorFor } from '@repo/db/testing'
import type { ActionDeps, JobsPort } from '../../src/index.js'
import { runTool, TOOLS, type ToolContext } from '../../src/mcp/index.js'
import type { TestToolResult } from './helpers.js'

type U = { userId: string; companyId: string }

let sql: Sql
let deps: ActionDeps
let a: U
let b: U
let admin: U
let fulano: string
let eu: string
const top: string[] = []
const created: string[] = []

const noJobs = new Proxy({} as JobsPort, {
  get: () => () => Promise.reject(new Error('tool de leitura não enfileira')),
})

const tool = (name: string) => {
  const def = TOOLS.find((t) => t.name === name)
  if (!def) throw new Error(`tool ${name} não existe`)
  return def
}

const tc = (u: U, over: Partial<ToolContext> = {}): ToolContext => ({
  deps,
  userId: u.userId,
  isPlatformAdmin: false,
  clientName: 'Claude',
  clientId: randomUUID(),
  ...over,
})

async function call(name: string, args: Record<string, unknown>, u: U, over: Partial<ToolContext> = {}) {
  const def = tool(name)
  const res = await runTool(def, args, tc(u, over))
  if (!res.isError) expect(def.output.safeParse(res.structuredContent).success).toBe(true)
  return res as unknown as TestToolResult
}

async function account(companyId: string, kind: 'own' | 'rival' | 'reference', handle: string, origin = 'web') {
  const [row] = await adminSql<{ id: string }[]>`
    insert into public.account (company_id, creator_id, kind, handle, origin, origin_detail, last_synced_at)
    values (${companyId}, ${await creatorFor(companyId, kind)}, ${kind}, ${handle}, ${origin}, ${origin === 'mcp' ? 'Claude' : null}, now()) returning id`
  return row!.id
}

async function post(companyId: string, accountId: string, daysAgo: number, views: number | null, likes: number | null = 10) {
  const [row] = await adminSql<{ id: string }[]>`
    insert into public.post (company_id, account_id, external_id, format, posted_at, views, likes, comments)
    values (${companyId}, ${accountId}, ${randomUUID()}, 'reel', now() - make_interval(days => ${daysAgo}), ${views}, ${likes}, 3)
    returning id`
  return row!.id
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  deps = { sql, jobs: noJobs }
  a = await createTestUser({ companyName: 'Contas A' })
  b = await createTestUser({ companyName: `Contas B ${randomUUID().slice(0, 6)}` })
  admin = await createTestUser({ companyName: 'Company do Superadmin' })
  created.push(a.userId, b.userId, admin.userId)
  await makePlatformAdmin(admin.userId)

  fulano = await account(a.companyId, 'rival', 'fulano', 'mcp')
  eu = await account(a.companyId, 'own', 'eu')
  await account(a.companyId, 'reference', 'referencia')
  await account(b.companyId, 'own', 'contadob')

  // Seguidores: 1000 antes do período (40 dias), 1100 no meio, 1250 agora.
  await adminSql`
    insert into public.account_snapshot (company_id, account_id, captured_at, followers)
    values (${a.companyId}, ${fulano}, now() - interval '40 days', 1000),
           (${a.companyId}, ${fulano}, now() - interval '20 days', 1100),
           (${a.companyId}, ${fulano}, now() - interval '1 hour', 1250)`

  // 8 posts no período (views 100×5, 600, 250, 30 com curtidas ocultas) e 1 fora (45 dias).
  for (let i = 0; i < 5; i++) await post(a.companyId, fulano, 10 - i, 100)
  top.push(await post(a.companyId, fulano, 4, 600))
  top.push(await post(a.companyId, fulano, 3, 250))
  await post(a.companyId, fulano, 2, 30, null)
  top.splice(2, 0, (await adminSql`select id from post where account_id = ${fulano} and views = 100 order by posted_at desc limit 1`)[0]!.id)
  await post(a.companyId, fulano, 45, 9999)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('list_accounts', () => {
  it('lista as contas da company com seguidores, posts coletados e origem; kind filtra', async () => {
    await adminSql`update public.account set display_name = 'Fulano da Silva', bio = 'bio do fulano',
      external_url = 'https://fulano.com', is_verified = true, category = 'Creator' where id = ${fulano}`
    const res = await call('list_accounts', {}, a)
    expect(res.isError).toBeUndefined()
    const list = res.structuredContent.accounts as Record<string, unknown>[]
    expect(list.map((x) => x.handle).sort()).toEqual(['eu', 'fulano', 'referencia'])
    const f = list.find((x) => x.handle === 'fulano')!
    expect(f).toMatchObject({
      id: fulano,
      kind: 'rival',
      status: 'active',
      followers: 1250,
      followers_null_reason: null,
      posts_collected: 9,
      origin: 'mcp',
      origin_detail: 'Claude',
      display_name: 'Fulano da Silva',
      bio: 'bio do fulano',
      external_url: 'https://fulano.com',
      is_verified: true,
      category: 'Creator',
    })
    expect(list.find((x) => x.handle === 'eu')).toMatchObject({ display_name: null, bio: null, is_verified: false })
    expect(f.last_synced_at).toMatch(/-03:00$/)
    expect(list.find((x) => x.handle === 'eu')).toMatchObject({ followers: null, followers_null_reason: 'not_provided', posts_collected: 0 })

    const rivals = await call('list_accounts', { kind: 'rival' }, a)
    expect((rivals.structuredContent.accounts as { handle: string }[]).map((x) => x.handle)).toEqual(['fulano'])
    expect(res.content[0].text).toMatch(/3 contas/)
  })
})

describe('list_accounts: outliers recentes (descobrir_rivais)', () => {
  it('outliers_3x e scored_posts entre os 30 mais recentes com score; texto da linha', async () => {
    const res = await call('list_accounts', { kind: 'rival' }, a)
    const f = (res.structuredContent.accounts as Record<string, unknown>[]).find((x) => x.handle === 'fulano')!
    // Com score: o 6º post de 100 views (5 anteriores), 600 (6x), 250 (2,5x) e 30; ≥3x só o de 600.
    expect(f).toMatchObject({ outliers_3x: 1, scored_posts: 4 })
    expect(res.content[0].text).toContain('· 1 de 4 posts ≥3x')
    const all = await call('list_accounts', {}, a)
    expect((all.structuredContent.accounts as Record<string, unknown>[]).find((x) => x.handle === 'eu')).toMatchObject({
      outliers_3x: 0,
      scored_posts: 0,
    })
  })
})

describe('get_account_overview', () => {
  it('get_account_overview por @ traz variação de seguidores e top 3', async () => {
    const res = await call('get_account_overview', { account: '@Fulano' }, a)
    expect(res.isError).toBeUndefined()
    const d = res.structuredContent as Record<string, any>
    expect(d.account).toMatchObject({
      id: fulano,
      handle: 'fulano',
      kind: 'rival',
      display_name: 'Fulano da Silva',
      bio: 'bio do fulano',
      external_url: 'https://fulano.com',
      is_verified: true,
      category: 'Creator',
    })
    expect(d.period_days).toBe(30)
    expect(d).toMatchObject({
      followers_start: 1000,
      followers_end: 1250,
      followers_change: 250,
      posts: 8,
      median_views: 100,
      views: 1380,
      likes: 70,
      comments: 24,
    })
    expect(d.top_posts.map((p: { id: string }) => p.id)).toEqual(top)
    expect(d.top_posts[0]).toMatchObject({ views: 600, account_handle: 'fulano' })
    expect(d.period_start).toMatch(/-03:00$/)
    expect(res.content[0].text).toMatch(/\+250/)
  })

  it('followers_by_day: líquido por dia com o ponto anterior ao período e melhor/pior dia no resumo', async () => {
    const res = await call('get_account_overview', { account: '@fulano' }, a)
    const days = res.structuredContent.followers_by_day as { day: string; followers: number; net: number | null; days_since_previous: number | null }[]
    expect(days.map((d) => [d.followers, d.net])).toEqual([
      [1100, 100],
      [1250, 150],
    ])
    expect(days[0]!.days_since_previous).toBe(20)
    // −20 dias e −1 hora: 20 dias de SP, ou 19 logo depois da meia-noite.
    expect(days[1]!.days_since_previous).toBeGreaterThanOrEqual(19)
    for (const d of days) expect(d.day).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(res.content[0].text).toMatch(/melhor dia \+150/)
    expect(res.content[0].text).toMatch(/pior dia \+100/)
  })

  it('sem snapshots e sem posts → nulos com null_reason, nunca 0', async () => {
    const res = await call('get_account_overview', { account: eu, period_days: 7 }, a)
    expect(res.structuredContent).toMatchObject({
      followers_start: null,
      followers_start_null_reason: 'not_provided',
      followers_change: null,
      posts: 0,
      median_views: null,
      median_views_null_reason: 'not_provided',
      views: null,
      likes: null,
      likes_null_reason: 'not_provided',
      top_posts: [],
      followers_by_day: [],
    })
  })

  it('conta de outra company (por @) → not_found', async () => {
    const res = await call('get_account_overview', { account: 'contadob' }, a)
    expect(res._meta).toMatchObject({ code: 'not_found' })
  })
})

describe('list_companies', () => {
  it('list_companies não aparece para usuário comum e lista para superadmin', async () => {
    const def = tool('list_companies')
    expect(def.adminOnly).toBe(true)
    expect(def.annotations.readOnlyHint).toBe(true)

    // Mesmo chamada direto, usuário comum recebe forbidden e nenhum dado.
    const denied = await call('list_companies', {}, a)
    expect(denied.isError).toBe(true)
    expect(denied._meta).toMatchObject({ code: 'forbidden' })

    const res = await call('list_companies', {}, admin, { isPlatformAdmin: true })
    expect(res.isError).toBeUndefined()
    const list = res.structuredContent.companies as Record<string, unknown>[]
    const mine = list.find((c) => c.id === b.companyId)
    expect(mine).toMatchObject({ own_handle: 'contadob', owner_email: `fulano-${b.userId}@teste.dev` })
    expect(list.some((c) => c.id === a.companyId)).toBe(true)

    const filtered = await call('list_companies', { query: 'CONTADOB' }, admin, { isPlatformAdmin: true })
    expect((filtered.structuredContent.companies as { id: string }[]).map((c) => c.id)).toEqual([b.companyId])
    const byName = await call('list_companies', { query: 'contas a' }, admin, { isPlatformAdmin: true })
    expect((byName.structuredContent.companies as { id: string }[]).map((c) => c.id)).toContain(a.companyId)
  })
})
