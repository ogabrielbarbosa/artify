import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { account, makeCaller, type U } from './helpers.js'

let sql: Sql
let call: ReturnType<typeof makeCaller>
let a: U
let b: U
let eu: string
const created: string[] = []

/** Posts de `views` em `weeksAgo` semanas atrás, no dia da semana `dayOffset` (0 = segunda UTC) às `utcTime`. */
async function slotPost(companyId: string, accountId: string, weeksAgo: number, dayOffset: number, utcTime: string, views: number) {
  await adminSql`
    insert into public.post (company_id, account_id, external_id, format, posted_at, views, likes, comments)
    values (${companyId}, ${accountId}, ${randomUUID()}, 'reel',
      date_trunc('week', now() - make_interval(weeks => ${weeksAgo} + 1)) + make_interval(days => ${dayOffset}) + ${utcTime}::time, ${views}, 5, 1)`
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  call = makeCaller(sql)
  a = await createTestUser({ companyName: 'Horários A' })
  b = await createTestUser({ companyName: `Horários B ${randomUUID().slice(0, 6)}` })
  created.push(a.userId, b.userId)
  eu = await account(a.companyId, 'own', 'eu')
  // Base: 6 posts de 100 views (domingo 03h SP), antigos, para o outlier ter mediana prévia.
  for (let w = 11; w >= 6; w--) await slotPost(a.companyId, eu, w, 6, '06:00', 100)
  // Terça 18h30 SP (21h30 UTC): 3 posts de 210 views → 2,1×.
  for (const w of [1, 2, 3]) await slotPost(a.companyId, eu, w, 1, '21:30', 210)
  // Quinta 09h30 SP (12h30 UTC): 2 posts de 150 views → 1,5×.
  for (const w of [1, 2]) await slotPost(a.companyId, eu, w, 3, '12:30', 150)
  // Sexta 12h30 SP: só 1 post gigante, não entra nas janelas (menos de 2 posts).
  await slotPost(a.companyId, eu, 1, 4, '15:30', 9000)
  await account(b.companyId, 'own', 'contab')
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('posting_time_performance', () => {
  it('nomeia as 3 melhores janelas no fuso de SP, com a conta própria por padrão', async () => {
    const res = await call('posting_time_performance', {}, a)
    expect(res.isError).toBeUndefined()
    const d = res.structuredContent as Record<string, any>
    expect(d.account.handle).toBe('eu')
    expect(d.period_days).toBe(90)
    expect(d.best_windows[0].text).toBe('terça 18h–21h (mediana 2,1×, 3 posts)')
    expect(d.best_windows[1].text).toBe('quinta 9h–12h (mediana 1,5×, 2 posts)')
    expect(d.best_windows.map((w: { text: string }) => w.text).join()).not.toMatch(/sexta/)
    expect(res.content[0].text).toContain('terça 18h–21h (mediana 2,1×, 3 posts)')

    const tue = d.cells.find((c: any) => c.dow === 2 && c.bucket === 6)
    expect(tue).toMatchObject({ posts: 3, median_views: 210, median_views_null_reason: null, median_outlier: 2.1 })
    const fri = d.cells.find((c: any) => c.dow === 5 && c.bucket === 4)
    expect(fri).toMatchObject({ posts: 1, median_views: 9000 })
  })

  it('conta de outra company → not_found', async () => {
    const res = await call('posting_time_performance', { account: 'eu' }, b)
    expect(res.isError).toBe(true)
    expect(res.structuredContent.code).toBe('not_found')
    const own = await call('posting_time_performance', { account: eu }, b)
    expect(own.structuredContent.code).toBe('not_found')
  })

  it('sem posts no período → sem janelas, texto honesto', async () => {
    const res = await call('posting_time_performance', { account: 'contab' }, b)
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent.best_windows).toEqual([])
  })
})
