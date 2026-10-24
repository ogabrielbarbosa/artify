import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, asAuthenticated, createTestUser, databaseUrl, deleteTestUsers } from '../src/testing.js'

// H1 — editor de carrossel: carousel_template, card_activity, carousel_template_id e id de slide.

const SYS_CLASSICO = '00000000-0000-4000-8000-000000000001'
const SYS_TWEET = '00000000-0000-4000-8000-000000000002'
const STYLE = { background: 'branco', accent: 'azul', font: 'inter' }

let sql: Sql
let a: { userId: string; companyId: string }
let b: { userId: string; companyId: string }
const created: string[] = []

async function pgCodeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p
  } catch (e) {
    const err = e as Error & { cause?: { code?: string }; code?: string }
    return err.cause?.code ?? err.code ?? err.message
  }
  throw new Error('esperava erro, mas a consulta passou')
}

async function card(companyId: string, content: unknown = {}) {
  const [row] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, status, content, origin)
    values (${companyId}, 'Carrossel', 'instagram', 'carousel', 'script', ${adminSql.json(content as never)}, 'web') returning id`
  return row!.id
}

async function template(companyId: string, name: string, isDefault = false) {
  const [row] = await adminSql<{ id: string }[]>`
    insert into carousel_template (company_id, name, base, style, is_default)
    values (${companyId}, ${name}, 'classico', ${adminSql.json(STYLE)}, ${isDefault}) returning id`
  return row!.id
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Editor A' })
  b = await createTestUser({ companyName: 'Editor B' })
  created.push(a.userId, b.userId)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('carousel_template', () => {
  it('os dois do sistema existem, todo mundo vê e ninguém muda', async () => {
    const rows = await asAuthenticated(adminSql, a.userId, (tx) => tx`select id, name, base from carousel_template where company_id is null order by id`)
    expect(rows).toEqual([
      { id: SYS_CLASSICO, name: 'Clássico', base: 'classico' },
      { id: SYS_TWEET, name: 'Tweet', base: 'tweet' },
    ])
    const upd = await withUser(sql, a.userId, (tx) => tx.execute(dsql`update carousel_template set name = 'X' where id = ${SYS_CLASSICO}`))
    expect(upd.count).toBe(0)
    const del = await withUser(sql, a.userId, (tx) => tx.execute(dsql`delete from carousel_template where id = ${SYS_TWEET}`))
    expect(del.count).toBe(0)
    expect(
      await pgCodeOf(
        withUser(sql, a.userId, (tx) =>
          tx.execute(dsql`insert into carousel_template (company_id, name, base, style) values (null, 'Meu', 'classico', ${JSON.stringify(STYLE)}::jsonb)`),
        ),
      ),
    ).toBe('42501')
  })

  it('A cria e edita o seu; B não vê', async () => {
    await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`insert into carousel_template (company_id, name, base, style, created_by)
        values (${a.companyId}, 'Escuro', 'tweet', ${JSON.stringify({ background: 'preto', accent: 'rosa', font: 'lora' })}::jsonb, ${a.userId})`),
    )
    const upd = await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`update carousel_template set options = '{"show_counter":false}' where company_id = ${a.companyId} and name = 'Escuro'`),
    )
    expect(upd.count).toBe(1)
    const seen = await asAuthenticated(adminSql, b.userId, (tx) => tx`select 1 from carousel_template where company_id = ${a.companyId}`)
    expect(seen).toHaveLength(0)
  })

  it('nome único por company sem caixa; um padrão por company; visual fora da lista recusado', async () => {
    await template(a.companyId, 'Clean')
    expect(await pgCodeOf(template(a.companyId, 'CLEAN'))).toBe('23505')
    await template(b.companyId, 'Clean')
    await template(a.companyId, 'Padrão 1', true)
    expect(await pgCodeOf(template(a.companyId, 'Padrão 2', true))).toBe('23505')
    expect(
      await pgCodeOf(
        adminSql`insert into carousel_template (company_id, name, base, style)
          values (${a.companyId}, 'Neon', 'classico', ${adminSql.json({ background: 'neon', accent: 'azul', font: 'inter' })})`,
      ),
    ).toBe('23514')
  })
})

describe('pipeline_card.carousel_template_id', () => {
  it('aceita do sistema e da própria company; recusa de outra', async () => {
    const id = await card(a.companyId)
    const mine = await template(a.companyId, 'Meu do card')
    const other = await template(b.companyId, 'Do B')
    await withUser(sql, a.userId, (tx) => tx.execute(dsql`update pipeline_card set carousel_template_id = ${SYS_TWEET} where id = ${id}`))
    await withUser(sql, a.userId, (tx) => tx.execute(dsql`update pipeline_card set carousel_template_id = ${mine} where id = ${id}`))
    expect(await pgCodeOf(adminSql`update pipeline_card set carousel_template_id = ${other} where id = ${id}`)).toBe('23514')
    await adminSql`delete from carousel_template where id = ${mine}`
    const [row] = await adminSql`select carousel_template_id from pipeline_card where id = ${id}`
    expect(row!.carousel_template_id).toBeNull()
  })
})

describe('card_activity', () => {
  it('A grava e lê como app_user; B não lê; authenticated não grava', async () => {
    const id = await card(a.companyId)
    await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`insert into card_activity (company_id, card_id, slide_id, action, fields, origin, origin_detail, created_by)
        values (${a.companyId}, ${id}, 's_abcdefgh', 'slide_set', '{title}', 'mcp', 'Claude', ${a.userId})`),
    )
    const mine = await asAuthenticated(adminSql, a.userId, (tx) => tx`select action, origin_detail from card_activity where card_id = ${id}`)
    expect(mine).toEqual([{ action: 'slide_set', origin_detail: 'Claude' }])
    const theirs = await asAuthenticated(adminSql, b.userId, (tx) => tx`select 1 from card_activity where card_id = ${id}`)
    expect(theirs).toHaveLength(0)
    expect(
      await pgCodeOf(
        asAuthenticated(adminSql, a.userId, (tx) =>
          tx`insert into card_activity (company_id, card_id, action, origin) values (${a.companyId}, ${id}, 'meta_set', 'web')`,
        ),
      ),
    ).toBe('42501')
    expect(
      await pgCodeOf(adminSql`insert into card_activity (company_id, card_id, action, origin) values (${a.companyId}, ${id}, 'inventado', 'web')`),
    ).toBe('23514')
  })

  it('está na publicação do Realtime', async () => {
    const rows = await adminSql`select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'card_activity'`
    expect(rows).toHaveLength(1)
  })
})

describe('backfill_slide_ids', () => {
  it('dá id a todo slide de carrossel sem id e mantém os que têm', async () => {
    const id = await card(a.companyId, { slides: [{ title: 'a', body: '' }, { id: 's_keepkeep', title: 'b', body: '' }], cta: null, caption: null })
    await adminSql`select public.backfill_slide_ids()`
    const [row] = await adminSql<{ content: { slides: { id: string }[] } }[]>`select content from pipeline_card where id = ${id}`
    const ids = row!.content.slides.map((s) => s.id)
    expect(ids[0]).toMatch(/^s_[0-9a-z]{8}$/)
    expect(ids[1]).toBe('s_keepkeep')
  })
})

describe('carousel_render.template_id', () => {
  it('existe e solta (set null) quando o template some', async () => {
    const id = await card(a.companyId)
    const t = await template(a.companyId, 'Do render')
    await adminSql`insert into carousel_render (company_id, card_id, template, template_id, style, content_hash, slide_count, origin)
      values (${a.companyId}, ${id}, 'classico', ${t}, ${adminSql.json(STYLE)}, 'h', 1, 'web')`
    await adminSql`delete from carousel_template where id = ${t}`
    const [row] = await adminSql`select template_id from carousel_render where card_id = ${id}`
    expect(row!.template_id).toBeNull()
  })
})
