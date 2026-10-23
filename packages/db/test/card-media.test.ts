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
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, origin) values (${companyId}, 'Card', 'web') returning id`
  return r!.id
}

const insertAs = (u: { userId: string; companyId: string }, cardId: string, o: { mime?: string; bytes?: number; companyId?: string } = {}) => {
  const id = randomUUID()
  const companyId = o.companyId ?? u.companyId
  return withUser(sql, u.userId, (tx) =>
    tx.execute(dsql`insert into card_media (id, company_id, card_id, kind, path, mime, bytes, origin, created_by)
      values (${id}, ${companyId}, ${cardId}, 'image', ${`${companyId}/${cardId}/${id}.jpg`}, ${o.mime ?? 'image/jpeg'},
        ${o.bytes ?? 100}, 'web', ${u.userId})`),
  ).then(() => id)
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser()
  b = await createTestUser()
  created.push(a.userId, b.userId)
})

afterAll(async () => {
  if (objects.length) {
    await adminSql.begin(async (tx) => {
      await tx`select set_config('storage.allow_delete_query', 'true', true)`
      await tx`delete from storage.objects where bucket_id = 'card-media' and name in ${tx(objects)}`
    })
  }
  await adminSql`delete from card_media_trash where path like ${`${a.companyId}/%`} or path like ${`${b.companyId}/%`}`
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('card_media', () => {
  it('app_user insere na própria company e não na alheia', async () => {
    const cardA = await card(a.companyId)
    const cardB = await card(b.companyId)
    await insertAs(a, cardA)
    expect(await pgErrorOf(insertAs(a, cardB, { companyId: b.companyId }))).toMatch(/row-level security/)
  })

  it('authenticated não insere', async () => {
    const cardA = await card(a.companyId)
    expect(
      await pgErrorOf(
        asAuthenticated(adminSql, a.userId, (tx) =>
          tx`insert into card_media (company_id, card_id, kind, path, mime, bytes, origin)
            values (${a.companyId}, ${cardA}, 'image', ${randomUUID()}, 'image/jpeg', 1, 'web')`,
        ),
      ),
    ).toMatch(/permission denied/)
  })

  it('app_user atualiza status e position, não path', async () => {
    const cardA = await card(a.companyId)
    const id = await insertAs(a, cardA)
    await withUser(sql, a.userId, (tx) => tx.execute(dsql`update card_media set status = 'ready', position = 2 where id = ${id}`))
    const [r] = await adminSql`select status, position from card_media where id = ${id}`
    expect(r).toMatchObject({ status: 'ready', position: 2 })
    expect(
      await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(dsql`update card_media set path = 'x' where id = ${id}`))),
    ).toMatch(/permission denied/)
  })

  it('checks de mime e bytes', async () => {
    const cardA = await card(a.companyId)
    expect(await pgErrorOf(insertAs(a, cardA, { mime: 'image/webp' }))).toMatch(/card_media_mime_check/)
    expect(await pgErrorOf(insertAs(a, cardA, { bytes: 0 }))).toMatch(/card_media_bytes_check/)
  })

  it('apagar o card manda o path para a lixeira, que ninguém lê', async () => {
    const cardA = await card(a.companyId)
    const id = await insertAs(a, cardA)
    const [{ path }] = (await adminSql`select path from card_media where id = ${id}`) as unknown as [{ path: string }]
    await adminSql`delete from pipeline_card where id = ${cardA}`
    expect(await adminSql`select 1 from card_media_trash where path = ${path}`).toHaveLength(1)
    expect(
      await pgErrorOf(asAuthenticated(adminSql, a.userId, (tx) => tx`select * from card_media_trash`)),
    ).toMatch(/permission denied/)
    expect(
      await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(dsql`select * from card_media_trash`))),
    ).toMatch(/permission denied/)
  })

  it('bucket privado com 50 MB e os 5 tipos', async () => {
    const [bk] = await adminSql`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'card-media'`
    expect(bk).toMatchObject({ public: false })
    expect(Number(bk!.file_size_limit)).toBe(52428800)
    expect([...bk!.allowed_mime_types].sort()).toEqual(
      ['application/pdf', 'image/jpeg', 'image/png', 'video/mp4', 'video/quicktime'].sort(),
    )
  })

  it('policy do Storage: só a pasta da própria company', async () => {
    const mine = `${a.companyId}/c/${randomUUID()}.jpg`
    const other = `${b.companyId}/c/${randomUUID()}.jpg`
    objects.push(mine, other)
    await adminSql`insert into storage.objects (bucket_id, name) values ('card-media', ${mine}), ('card-media', ${other})`
    const rows = await asAuthenticated(
      adminSql,
      a.userId,
      (tx) => tx`select name from storage.objects where bucket_id = 'card-media' and name in (${mine}, ${other})`,
    )
    expect(rows.map((r) => r.name)).toEqual([mine])
  })
})
