import { randomUUID } from 'node:crypto'
import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, asAuthenticated, createTestUser, databaseUrl, deleteTestUsers } from '../src/testing.js'

let sql: Sql
let a: { userId: string; companyId: string }
let b: { userId: string; companyId: string }
const created: string[] = []
const objects: string[] = []

async function pgErrorOf(p: Promise<unknown>): Promise<string> {
  try {
    await p
  } catch (e) {
    const err = e as Error & { cause?: Error }
    return err.cause?.message ?? err.message
  }
  throw new Error('esperava erro, mas a consulta passou')
}

async function card(companyId: string) {
  const [row] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, status, origin)
    values (${companyId}, 'Carrossel', 'instagram', 'carousel', 'script', 'web') returning id`
  return row!.id
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Look A' })
  b = await createTestUser({ companyName: 'Look B' })
  created.push(a.userId, b.userId)
})

afterAll(async () => {
  if (objects.length) {
    await adminSql.begin(async (tx) => {
      await tx`select set_config('storage.allow_delete_query', 'true', true)`
      await tx`delete from storage.objects where bucket_id = 'carousel-photos' and name in ${tx(objects)}`
    })
  }
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('carousel_look', () => {
  it('app_user grava e lê; outra company não vê; authenticated não escreve', async () => {
    await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`insert into carousel_look (company_id, design, updated_by)
        values (${a.companyId}, ${JSON.stringify({ accent: '#16A34A' })}::jsonb, ${a.userId})`),
    )
    await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`update carousel_look set design = '{"background":"#000000"}'::jsonb, updated_by = ${a.userId}
        where company_id = ${a.companyId}`),
    )
    const [row] = await adminSql`select design from carousel_look where company_id = ${a.companyId}`
    expect(row!.design).toEqual({ background: '#000000' })
    expect(await asAuthenticated(adminSql, b.userId, (tx) => tx`select 1 from carousel_look where company_id = ${a.companyId}`)).toHaveLength(0)
    expect(await asAuthenticated(adminSql, a.userId, (tx) => tx`select 1 from carousel_look where company_id = ${a.companyId}`)).toHaveLength(1)
    expect(
      await pgErrorOf(asAuthenticated(adminSql, a.userId, (tx) => tx`update carousel_look set design = '{}'::jsonb where company_id = ${a.companyId}`)),
    ).toMatch(/permission denied/)
  })
})

describe('pipeline_card.carousel_design e card_activity', () => {
  it('app_user atualiza o design do card; actions novas valem', async () => {
    const c = await card(a.companyId)
    await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`update pipeline_card set carousel_design = '{"accent":"#EC4899"}'::jsonb where id = ${c}`),
    )
    const [row] = await adminSql`select carousel_design from pipeline_card where id = ${c}`
    expect(row!.carousel_design).toEqual({ accent: '#EC4899' })
    for (const action of ['outline_set', 'design_set', 'photo_set']) {
      await withUser(sql, a.userId, (tx) =>
        tx.execute(dsql`insert into card_activity (company_id, card_id, action, origin)
          values (${a.companyId}, ${c}, ${action}, 'web')`),
      )
    }
    expect(await adminSql`select 1 from card_activity where card_id = ${c} and action in ('outline_set','design_set','photo_set')`).toHaveLength(3)
  })

  it('carousel_render tem design', async () => {
    const c = await card(a.companyId)
    await adminSql`insert into carousel_render (company_id, card_id, template, style, content_hash, slide_count, origin, design)
      values (${a.companyId}, ${c}, 'classico', '{}'::jsonb, 'h', 0, 'web', '{"accent":"#000000"}'::jsonb)`
    const [row] = await adminSql`select design from carousel_render where card_id = ${c}`
    expect(row!.design).toEqual({ accent: '#000000' })
  })
})

describe('carousel_photo', () => {
  it('invisível para outra company; app_user insere e apaga; authenticated não escreve', async () => {
    const id = randomUUID()
    await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`insert into carousel_photo (id, company_id, path, width, height, bytes, origin, created_by)
        values (${id}, ${a.companyId}, ${`${a.companyId}/${id}.jpg`}, 1080, 1350, 1000, 'web', ${a.userId})`),
    )
    expect(await asAuthenticated(adminSql, b.userId, (tx) => tx`select 1 from carousel_photo where id = ${id}`)).toHaveLength(0)
    expect(await asAuthenticated(adminSql, a.userId, (tx) => tx`select 1 from carousel_photo where id = ${id}`)).toHaveLength(1)
    expect(
      await pgErrorOf(
        asAuthenticated(adminSql, a.userId, (tx) => tx`delete from carousel_photo where id = ${id}`),
      ),
    ).toMatch(/permission denied/)
    // outra company não marca `ready` (a RLS filtra a linha); authenticated não escreve
    await withUser(sql, b.userId, (tx) => tx.execute(dsql`update carousel_photo set ready = true where id = ${id}`))
    expect(await adminSql`select 1 from carousel_photo where id = ${id} and ready = false`).toHaveLength(1)
    await withUser(sql, a.userId, (tx) => tx.execute(dsql`update carousel_photo set ready = true, bytes = 900 where id = ${id}`))
    expect(await adminSql`select 1 from carousel_photo where id = ${id} and ready and bytes = 900`).toHaveLength(1)
    await withUser(sql, b.userId, (tx) => tx.execute(dsql`delete from carousel_photo where id = ${id}`))
    expect(await adminSql`select 1 from carousel_photo where id = ${id}`).toHaveLength(1)
    await withUser(sql, a.userId, (tx) => tx.execute(dsql`delete from carousel_photo where id = ${id}`))
    expect(await adminSql`select 1 from carousel_photo where id = ${id}`).toHaveLength(0)
  })

  it('bucket privado de 10 MB só JPEG e PNG e policy por pasta da company', async () => {
    const [bk] = await adminSql`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'carousel-photos'`
    expect(bk).toMatchObject({ public: false })
    expect(Number(bk!.file_size_limit)).toBe(10485760)
    expect([...bk!.allowed_mime_types].sort()).toEqual(['image/jpeg', 'image/png'])
    const mine = `${a.companyId}/${randomUUID()}.jpg`
    const other = `${b.companyId}/${randomUUID()}.jpg`
    objects.push(mine, other)
    await adminSql`insert into storage.objects (bucket_id, name) values ('carousel-photos', ${mine}), ('carousel-photos', ${other})`
    const rows = await asAuthenticated(
      adminSql,
      a.userId,
      (tx) => tx`select name from storage.objects where bucket_id = 'carousel-photos' and name in (${mine}, ${other})`,
    )
    expect(rows.map((r) => r.name)).toEqual([mine])
  })
})
