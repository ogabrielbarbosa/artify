import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'

// A medida do texto quebrou (ex.: fonte que não entrou no pacote da Vercel): o slide salva assim mesmo.
vi.mock('@repo/render/fit', async (orig) => ({
  ...(await orig<typeof import('@repo/render/fit')>()),
  fitDeck: () => {
    throw new Error('ENOENT: inter-400.ttf')
  },
}))

const { setCarouselSlide } = await import('../src/index.js')

let sql: Sql
const created: string[] = []
beforeAll(() => {
  sql = createSql(databaseUrl)
})
afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('setCarouselSlide sem a medida do texto', () => {
  it('salva o slide e devolve warnings vazio', async () => {
    const u = await createTestUser()
    created.push(u.userId)
    const [c] = await adminSql<{ id: string }[]>`
      insert into pipeline_card (company_id, title, platform, format, content, status, origin)
      values (${u.companyId}, 'C', 'instagram', 'carousel', ${adminSql.json({ slides: [], cta: null, caption: null })}, 'script', 'web') returning id`
    const jobs = new Proxy({} as never, { get: () => async () => ({ jobId: randomUUID() }) })
    const ctx = { userId: u.userId, companyId: u.companyId, isPlatformAdmin: false, actingAsAdmin: false, origin: 'mcp' as const, originDetail: 'Claude' }
    const r = await setCarouselSlide({ sql, jobs }, ctx, { cardId: c!.id, title: 'Capa', body: 'x' })
    expect(r).toMatchObject({ total: 1, warnings: [] })
    const [row] = await adminSql<{ content: { slides: { title: string }[] } }[]>`select content from pipeline_card where id = ${c!.id}`
    expect(row!.content.slides[0]!.title).toBe('Capa')
  })
})
