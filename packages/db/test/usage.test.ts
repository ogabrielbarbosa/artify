import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '../src/index.js'
import {
  adminSql,
  asAuthenticated,
  createTestUser,
  databaseUrl,
  deleteTestUsers,
  makePlatformAdmin,
} from '../src/testing.js'

// Custos: usage_event + usage_price → usage_cost → admin_usage_*.

let sql: Sql
let a: { userId: string; companyId: string }
let admin: { userId: string; companyId: string }
const created: string[] = []
const SKU = `teste-modelo-${Date.now()}`
const MONTH = '2025-03-01'
const AT = '2025-03-15T15:00:00Z'

async function event(e: {
  provider: 'gemini' | 'apify'
  operation?: string
  sku?: string
  queue?: string | null
  postId?: string | null
  jobId?: string | null
  contentKind?: string | null
  input?: number
  output?: number
  cost?: number | null
  at?: string
  companyId?: string | null
}) {
  await adminSql`
    insert into usage_event (company_id, provider, operation, sku, input_tokens, output_tokens, cost_usd,
                             queue, post_id, job_id, content_kind, created_at)
    values (${e.companyId === undefined ? a.companyId : e.companyId}, ${e.provider},
            ${e.operation ?? (e.provider === 'apify' ? 'actor' : 'structured')}, ${e.sku ?? SKU},
            ${e.input ?? 0}, ${e.output ?? 0}, ${e.cost ?? null}, ${e.queue ?? null}, ${e.postId ?? null},
            ${e.jobId ?? null}, ${e.contentKind ?? null}, ${e.at ?? AT})`
}

const asAdmin = <T>(q: (tx: Parameters<Parameters<typeof asAuthenticated>[2]>[0]) => Promise<T>) =>
  asAuthenticated(sql, admin.userId, q)

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser()
  admin = await createTestUser()
  created.push(a.userId, admin.userId)
  await makePlatformAdmin(admin.userId)
  // Preço de teste: 1 US$/M de entrada e 2 US$/M de saída; a partir de abril, o dobro.
  await adminSql`
    insert into usage_price (provider, sku, kind, usd_per_unit, valid_from) values
      ('gemini', ${SKU}, 'input', ${1 / 1e6}, '2025-01-01'),
      ('gemini', ${SKU}, 'output', ${2 / 1e6}, '2025-01-01'),
      ('gemini', ${SKU}, 'input', ${2 / 1e6}, '2025-04-01'),
      ('gemini', ${SKU}, 'output', ${4 / 1e6}, '2025-04-01')`

  const p1 = crypto.randomUUID()
  const p2 = crypto.randomUUID()
  // Dois reels: 1M+1M tokens cada (3 US$ cada pelo preço de março) e uma coleta do Apify de 0,40.
  await event({ provider: 'gemini', queue: 'analyze_post', postId: p1, contentKind: 'video', input: 1e6, output: 1e6 })
  await event({ provider: 'gemini', queue: 'analyze_post', postId: p2, contentKind: 'video', input: 1e6, output: 1e6 })
  // Mesmo post de novo (embedding): conta uma unidade só.
  await event({ provider: 'gemini', operation: 'embed', queue: 'analyze_post', postId: p2, contentKind: 'video', input: 0 })
  await event({ provider: 'apify', queue: 'ingest_account', jobId: crypto.randomUUID(), cost: 0.4 })
  // Modelo sem preço.
  await event({ provider: 'gemini', sku: 'teste-sem-preco', queue: 'research_day', jobId: crypto.randomUUID(), input: 10 })
})

afterAll(async () => {
  await adminSql`delete from usage_event where sku like 'teste-%'`
  await adminSql`delete from usage_price where sku = ${SKU}`
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('admin_usage_breakdown', () => {
  it('soma por tipo de conteúdo, com unidades e média', async () => {
    const rows = await asAdmin((tx) => tx`select * from admin_usage_breakdown(${MONTH}::date, ${a.companyId}::uuid)`)
    const byCat = Object.fromEntries(rows.map((r) => [r.category, r]))
    expect(byCat.post_video).toMatchObject({ units: 2, unpriced_events: 0 })
    expect(Number(byCat.post_video.total_usd)).toBeCloseTo(6)
    expect(Number(byCat.post_video.avg_usd)).toBeCloseTo(3)
    expect(Number(byCat.post_video.ai_usd)).toBeCloseTo(6)
    expect(Number(byCat.account_collect.apify_usd)).toBeCloseTo(0.4)
    expect(byCat.account_collect.units).toBe(1)
    expect(byCat.research).toMatchObject({ unpriced_events: 1 })
    // Ordenado pelo total.
    expect(rows[0]!.category).toBe('post_video')
  })

  it('usa o preço vigente na data do evento', async () => {
    await event({ provider: 'gemini', queue: 'voice_guide', jobId: crypto.randomUUID(), input: 1e6, output: 1e6, at: '2025-04-10T12:00:00Z' })
    const rows = await asAdmin((tx) => tx`select * from admin_usage_breakdown('2025-04-01'::date, ${a.companyId}::uuid)`)
    expect(Number(rows.find((r) => r.category === 'voice_guide')!.total_usd)).toBeCloseTo(6)
  })
})

describe('admin_usage_months e admin_usage_companies', () => {
  it('imagens do Canva (canvas_image) têm categoria própria', async () => {
    await event({ provider: 'gemini', operation: 'image', queue: 'canvas_image', jobId: crypto.randomUUID(), input: 1e6, at: '2025-05-10T12:00:00Z' })
    const rows = await asAdmin((tx) => tx`select * from admin_usage_breakdown('2025-05-01'::date, ${a.companyId}::uuid)`)
    expect(rows.map((r) => r.category)).toEqual(['canvas_image'])
  })

  it('mês a mês, separado em IA e Apify', async () => {
    const rows = await asAdmin((tx) => tx`select * from admin_usage_months(${a.companyId}::uuid)`)
    const march = rows.find((r) => new Date(r.month).toISOString().startsWith('2025-03'))
    expect(Number(march!.total_usd)).toBeCloseTo(6.4)
    expect(Number(march!.apify_usd)).toBeCloseTo(0.4)
    expect(march!.unpriced_events).toBe(1)
  })

  it('por company; company apagada fica com nome nulo e o custo mantido', async () => {
    const gone = await createTestUser()
    await event({ provider: 'apify', companyId: gone.companyId, queue: 'sync_account', cost: 1.25, sku: 'teste-gone' })
    await deleteTestUsers([gone.userId])
    const rows = await asAdmin((tx) => tx`select * from admin_usage_companies(${MONTH}::date)`)
    expect(rows.find((r) => r.company_id === a.companyId)).toMatchObject({ name: expect.any(String) })
    const orphan = await adminSql`select company_id, cost_usd from usage_event where sku = 'teste-gone'`
    expect(orphan).toEqual([{ company_id: null, cost_usd: '1.250000' }])
    expect(rows.some((r) => r.company_id === null && r.name === null)).toBe(true)
  })
})

describe('acesso', () => {
  it('quem não é superadmin recebe 42501 e authenticated não lê usage_event', async () => {
    for (const q of [
      'select * from admin_usage_months()',
      'select * from admin_usage_breakdown()',
      'select * from admin_usage_companies()',
    ]) {
      const err = await asAuthenticated(sql, a.userId, (tx) => tx.unsafe(q)).catch((e: { code?: string }) => e)
      expect((err as { code?: string }).code).toBe('42501')
    }
    const read = await asAuthenticated(sql, a.userId, (tx) => tx`select * from usage_event`).catch((e: { code?: string }) => e)
    expect((read as { code?: string }).code).toBe('42501')
  })
})
