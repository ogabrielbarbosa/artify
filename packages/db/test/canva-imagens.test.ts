import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '../src/testing.js'

let sql: Sql
let a: { userId: string; companyId: string }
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

let n = 0
async function photo(extra: { mime?: string; source?: string; cutoutOf?: string | null } = {}) {
  const path = `${a.companyId}/p${Date.now()}-${n++}.png`
  const rows = await withUser(sql, a.userId, (tx) =>
    tx.execute(dsql`insert into carousel_photo (company_id, path, width, height, bytes, origin, mime, source, cutout_of)
      values (${a.companyId}, ${path}, 10, 10, 10, 'web', ${extra.mime ?? 'image/jpeg'}, ${extra.source ?? 'upload'},
        ${extra.cutoutOf ?? null}) returning id`),
  )
  return (rows as unknown as { id: string }[])[0]!.id
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Imagens A' })
  created.push(a.userId)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('canva imagens', () => {
  it('recorte PNG aponta para a original e some junto com ela', async () => {
    const orig = await photo()
    const cut = await photo({ mime: 'image/png', source: 'cutout', cutoutOf: orig })
    const [row] = await adminSql`select mime, source, cutout_of from carousel_photo where id = ${cut}`
    expect(row).toMatchObject({ mime: 'image/png', source: 'cutout', cutout_of: orig })
    await adminSql`delete from carousel_photo where id = ${orig}`
    const left = await adminSql`select id from carousel_photo where id = ${cut}`
    expect(left).toHaveLength(0)
  })

  it('padrões e checks', async () => {
    const id = await photo()
    const [row] = await adminSql`select mime, source, source_url, prompt from carousel_photo where id = ${id}`
    expect(row).toMatchObject({ mime: 'image/jpeg', source: 'upload', source_url: null, prompt: null })
    expect(await pgErrorOf(photo({ source: 'x' }))).toMatch(/check/)
    expect(await pgErrorOf(photo({ mime: 'image/gif' }))).toMatch(/check/)
  })

  it('job canvas_image', async () => {
    const [row] = await adminSql`
      insert into job (company_id, kind, status, origin) values (${a.companyId}, 'canvas_image', 'queued', 'web') returning kind`
    expect(row!.kind).toBe('canvas_image')
  })

  it('bucket aceita PNG até 10 MB', async () => {
    const [b] = await adminSql`select file_size_limit, allowed_mime_types from storage.buckets where id = 'carousel-photos'`
    expect(Number(b!.file_size_limit)).toBe(10485760)
    expect([...(b!.allowed_mime_types as string[])].sort()).toEqual(['image/jpeg', 'image/png'])
  })

  it('usage_cost multiplica imagens pelo preço image', async () => {
    const sku = `img-test-${Date.now()}`
    await adminSql`insert into usage_price (provider, sku, kind, usd_per_unit, valid_from)
      values ('gemini', ${sku}, 'image', 0.04, '2026-01-01')`
    const [ev] = await adminSql`
      insert into usage_event (company_id, provider, operation, sku, images, queue)
      values (${a.companyId}, 'gemini', 'image', ${sku}, 3, 'canvas_image') returning id`
    const [c] = await adminSql`select cost_usd from usage_cost where id = ${ev!.id}`
    expect(Number(c!.cost_usd)).toBeCloseTo(0.12, 6)
    await adminSql`delete from usage_event where id = ${ev!.id}`
    await adminSql`delete from usage_price where sku = ${sku}`
  })
})
