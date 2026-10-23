import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, asAuthenticated, createTestUser, databaseUrl, deleteTestUsers } from '../src/testing.js'

let sql: Sql
let a: { userId: string; companyId: string }
let b: { userId: string; companyId: string }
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

async function card(companyId: string, format = 'carousel') {
  const [row] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, status, origin)
    values (${companyId}, 'Carrossel', 'instagram', ${format}, 'script', 'web') returning id`
  return row!.id
}

async function render(companyId: string, cardId: string, slidePaths: string[] = []) {
  const [row] = await adminSql<{ id: string }[]>`
    insert into carousel_render (company_id, card_id, template, style, content_hash, slide_count, slide_paths, origin)
    values (${companyId}, ${cardId}, 'classico', ${adminSql.json({ background: 'branco', accent: 'azul', font: 'inter' })},
      'abc', ${slidePaths.length}, ${slidePaths}, 'web')
    returning id`
  return row!.id
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Carrossel A' })
  b = await createTestUser({ companyName: 'Carrossel B' })
  created.push(a.userId, b.userId)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('carousel_style', () => {
  it('app_user faz upsert e lê; outra company não vê', async () => {
    const upsert = (bg: string) =>
      withUser(sql, a.userId, (tx) =>
        tx.execute(dsql`insert into carousel_style (company_id, default_template, background, accent, font, updated_by)
          values (${a.companyId}, 'tweet', ${bg}, 'verde', 'lora', ${a.userId})
          on conflict (company_id) do update set background = excluded.background, updated_at = now(),
            updated_by = excluded.updated_by`),
      )
    await upsert('creme')
    await upsert('preto')
    const [row] = await adminSql`select background, default_template from carousel_style where company_id = ${a.companyId}`
    expect(row).toMatchObject({ background: 'preto', default_template: 'tweet' })
    const seen = await asAuthenticated(
      adminSql,
      b.userId,
      (tx) => tx`select 1 from carousel_style where company_id = ${a.companyId}`,
    )
    expect(seen).toHaveLength(0)
    expect(
      await pgErrorOf(
        asAuthenticated(adminSql, a.userId, (tx) => tx`update carousel_style set font = 'inter' where company_id = ${a.companyId}`),
      ),
    ).toMatch(/permission denied/)
  })

  it('checks das listas', async () => {
    for (const [col, val] of [
      ['background', 'azul'],
      ['font', 'arial'],
      ['default_template', 'x'],
      ['accent', 'dourado'],
    ] as const) {
      expect(
        await pgErrorOf(adminSql`insert into carousel_style ${adminSql({ company_id: b.companyId, [col]: val })}`),
      ).toMatch(/violates/)
    }
  })
})

describe('carousel_render', () => {
  it('um por card, RLS e só leitura', async () => {
    const c = await card(a.companyId)
    await render(a.companyId, c)
    expect(await pgErrorOf(render(a.companyId, c))).toMatch(/carousel_render_card_id_key/)
    const seen = await asAuthenticated(adminSql, b.userId, (tx) => tx`select 1 from carousel_render where card_id = ${c}`)
    expect(seen).toHaveLength(0)
    const mine = await asAuthenticated(adminSql, a.userId, (tx) => tx`select 1 from carousel_render where card_id = ${c}`)
    expect(mine).toHaveLength(1)
    expect(
      await pgErrorOf(
        withUser(sql, a.userId, (tx) =>
          tx.execute(dsql`insert into carousel_render (company_id, card_id, template, style, content_hash, slide_count, origin)
            values (${a.companyId}, ${c}, 'tweet', '{}'::jsonb, 'x', 1, 'web')`),
        ),
      ),
    ).toMatch(/permission denied/)
  })

  it('apagar o render apaga as mídias dele e manda tudo para a lixeira', async () => {
    const c = await card(a.companyId)
    const base = `${a.companyId}/${c}`
    const r = await render(a.companyId, c, [`${base}/render-x-01.jpg`, `${base}/render-x-02.jpg`])
    for (const [i, p] of [`${base}/render-x-01.jpg`, `${base}/render-x-02.jpg`].entries()) {
      await adminSql`
        insert into card_media (company_id, card_id, kind, path, mime, bytes, width, height, position, status, origin, render_id)
        values (${a.companyId}, ${c}, 'image', ${p}, 'image/jpeg', 1000, 1080, 1350, ${i}, 'ready', 'web', ${r})`
    }
    await adminSql`delete from carousel_render where id = ${r}`
    expect(await adminSql`select 1 from card_media where card_id = ${c}`).toHaveLength(0)
    const trash = await adminSql`select path from card_media_trash where path like ${`${base}/%`}`
    expect(trash.map((t) => t.path).sort()).toEqual([`${base}/render-x-01.jpg`, `${base}/render-x-02.jpg`])
  })

  it('documento: slide_paths sem card_media também vão para a lixeira', async () => {
    const c = await card(a.companyId)
    const base = `${a.companyId}/${c}`
    const r = await render(a.companyId, c, [`${base}/render-y-01.jpg`])
    await adminSql`delete from carousel_render where id = ${r}`
    const trash = await adminSql`select path from card_media_trash where path = ${`${base}/render-y-01.jpg`}`
    expect(trash).toHaveLength(1)
  })

  it('está no realtime', async () => {
    const rows = await adminSql`
      select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'carousel_render'`
    expect(rows).toHaveLength(1)
  })
})

describe('job.card_id', () => {
  it('um render_carousel ativo por card; card apagado zera o card_id', async () => {
    const c = await card(b.companyId)
    const insert = () => adminSql<{ id: string }[]>`
      insert into job (company_id, kind, card_id, status, origin)
      values (${b.companyId}, 'render_carousel', ${c}, 'queued', 'web') returning id`
    const [first] = await insert()
    expect(await pgErrorOf(insert())).toMatch(/job_render_carousel_active_key/)
    await adminSql`delete from pipeline_card where id = ${c}`
    const [row] = await adminSql`select card_id from job where id = ${first!.id}`
    expect(row!.card_id).toBeNull()
  })
})
