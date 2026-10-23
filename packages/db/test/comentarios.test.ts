import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, asAuthenticated, createTestUser, creatorFor, databaseUrl, deleteTestUsers } from '../src/testing.js'

let sql: Sql
let a: { userId: string; companyId: string }
let b: { userId: string; companyId: string }
let accountA: string
let accountB: string
let postA: string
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

async function ownAccount(companyId: string, handle: string) {
  const [row] = await adminSql<{ id: string }[]>`
    insert into account (company_id, creator_id, kind, platform, handle, origin)
    values (${companyId}, ${await creatorFor(companyId, 'own')}, 'own', 'instagram', ${handle}, 'web')
    returning id`
  return row!.id
}

let seq = 0
async function comment(companyId: string, accountId: string, o: { postId?: string | null; text?: string } = {}) {
  const [row] = await adminSql<{ id: string }[]>`
    insert into audience_comment (company_id, account_id, platform, external_id, media_id, post_id, text,
      like_count, author_hash, commented_at)
    values (${companyId}, ${accountId}, 'instagram', ${`c-${Date.now()}-${++seq}`}, 'm-1', ${o.postId ?? null},
      ${o.text ?? 'Como conecta no WhatsApp?'}, 2, 'abcdef0123456789', now())
    returning id`
  return row!.id
}

async function question(companyId: string, o: { status?: string; text?: string } = {}) {
  const [row] = await adminSql<{ id: string }[]>`
    insert into audience_question (company_id, platform, text, kind, mentions, likes, first_seen, last_seen, status)
    values (${companyId}, 'instagram', ${o.text ?? 'Como conectar o Claude no WhatsApp?'}, 'question', 3, 10, now(), now(),
      ${o.status ?? 'open'})
    returning id`
  return row!.id
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await createTestUser({ companyName: 'Comentários A' })
  b = await createTestUser({ companyName: 'Comentários B' })
  created.push(a.userId, b.userId)
  accountA = await ownAccount(a.companyId, 'coment_a')
  accountB = await ownAccount(b.companyId, 'coment_b')
  const [p] = await adminSql<{ id: string }[]>`
    insert into post (company_id, account_id, platform, external_id, format)
    values (${a.companyId}, ${accountA}, 'instagram', ${`sc-${Date.now()}`}, 'reel') returning id`
  postA = p!.id
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('audience_comment e comment_media_state', () => {
  it('são invisíveis ao authenticated e ao app_user', async () => {
    await comment(a.companyId, accountA)
    await adminSql`
      insert into comment_media_state (account_id, media_id, company_id, shortcode, comments_count, collected_at)
      values (${accountA}, 'm-1', ${a.companyId}, 'SC1', 3, now())`
    for (const table of ['audience_comment', 'comment_media_state']) {
      expect(await pgErrorOf(asAuthenticated(adminSql, a.userId, (tx) => tx`select * from ${tx(table)}`))).toMatch(
        /permission denied/,
      )
      expect(
        await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(dsql.raw(`select * from public.${table}`)))),
      ).toMatch(/permission denied/)
    }
  })

  it('checks de plataforma e tamanho', async () => {
    expect(
      await pgErrorOf(adminSql`
        insert into audience_comment (company_id, account_id, platform, external_id, media_id, text, author_hash, commented_at)
        values (${a.companyId}, ${accountA}, 'linkedin', 'x-li', 'm', 'oi oi', 'h', now())`),
    ).toMatch(/audience_comment_platform_check|violates/)
    expect(await pgErrorOf(comment(a.companyId, accountA, { text: 'x'.repeat(1001) }))).toMatch(/violates/)
  })

  it('apagar o post zera o post_id', async () => {
    const [p] = await adminSql<{ id: string }[]>`
      insert into post (company_id, account_id, platform, external_id, format)
      values (${a.companyId}, ${accountA}, 'instagram', ${`sc-del-${Date.now()}`}, 'reel') returning id`
    const id = await comment(a.companyId, accountA, { postId: p!.id })
    await adminSql`delete from post where id = ${p!.id}`
    const [row] = await adminSql`select post_id from audience_comment where id = ${id}`
    expect(row!.post_id).toBeNull()
  })
})

describe('audience_question', () => {
  it('RLS por company', async () => {
    const qa = await question(a.companyId)
    await question(b.companyId)
    const rows = await asAuthenticated(
      adminSql,
      a.userId,
      (tx) => tx`select id, company_id from audience_question where company_id in (${a.companyId}, ${b.companyId})`,
    )
    expect(rows.map((r) => r.id)).toEqual([qa])
    expect(
      await pgErrorOf(
        asAuthenticated(adminSql, a.userId, (tx) => tx`update audience_question set status = 'dismissed' where id = ${qa}`),
      ),
    ).toMatch(/permission denied/)
  })

  it('app_user só atualiza as colunas liberadas', async () => {
    const qa = await question(a.companyId)
    const [prof] = await adminSql<{ id: string }[]>`select id from profile where id = ${a.userId}`
    await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`update audience_question set status = 'dismissed', status_changed_at = now(),
        status_changed_by = ${prof!.id} where id = ${qa}`),
    )
    const [row] = await adminSql`select status from audience_question where id = ${qa}`
    expect(row!.status).toBe('dismissed')
    expect(
      await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(dsql`update audience_question set text = 'x' where id = ${qa}`))),
    ).toMatch(/permission denied/)
    expect(
      await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(dsql`update audience_question set mentions = 9 where id = ${qa}`))),
    ).toMatch(/permission denied/)
    expect(
      await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(dsql`delete from audience_question where id = ${qa}`))),
    ).toMatch(/permission denied/)
    expect(
      await pgErrorOf(
        withUser(sql, a.userId, (tx) =>
          tx.execute(dsql`insert into audience_question (company_id, platform, text, kind, first_seen, last_seen)
            values (${a.companyId}, 'instagram', 'x', 'question', now(), now())`),
        ),
      ),
    ).toMatch(/permission denied/)
  })

  it('checks', async () => {
    expect(
      await pgErrorOf(adminSql`
        insert into audience_question (company_id, platform, text, kind, first_seen, last_seen)
        values (${a.companyId}, 'instagram', 'x', 'outro', now(), now())`),
    ).toMatch(/violates/)
    expect(await pgErrorOf(question(a.companyId, { status: 'x' }))).toMatch(/violates/)
    expect(await pgErrorOf(question(a.companyId, { text: 'x'.repeat(301) }))).toMatch(/violates/)
    const [card] = await adminSql<{ id: string }[]>`
      insert into pipeline_card (company_id, title, platform, format, status, origin)
      values (${a.companyId}, 'c', 'instagram', 'reel', 'idea', 'web') returning id`
    const qa = await question(a.companyId)
    expect(
      await pgErrorOf(adminSql`update audience_question set used_card_id = ${card!.id} where id = ${qa}`),
    ).toMatch(/audience_question_used_card_check/)
    await adminSql`update audience_question set used_card_id = ${card!.id}, status = 'used' where id = ${qa}`
    await adminSql`delete from pipeline_card where id = ${card!.id}`
    const [row] = await adminSql`select used_card_id from audience_question where id = ${qa}`
    expect(row!.used_card_id).toBeNull()
  })
})

describe('dedupe do collect_comments', () => {
  it('um job ativo por conta', async () => {
    const insert = () => adminSql`
      insert into job (company_id, kind, account_id, status, origin)
      values (${b.companyId}, 'collect_comments', ${accountB}, 'queued', 'automation') returning id`
    const [first] = await insert()
    expect(await pgErrorOf(insert())).toMatch(/job_collect_comments_active_key/)
    await adminSql`update job set status = 'succeeded' where id = ${first!.id}`
    await insert()
  })
})

describe('cascade da company', () => {
  it('apaga as três tabelas', async () => {
    const c = await createTestUser({ companyName: 'Comentários C' })
    const acc = await ownAccount(c.companyId, 'coment_c')
    await comment(c.companyId, acc)
    await question(c.companyId)
    await adminSql`
      insert into comment_media_state (account_id, media_id, company_id, comments_count, collected_at)
      values (${acc}, 'm-c', ${c.companyId}, 1, now())`
    await adminSql`delete from company where id = ${c.companyId}`
    for (const t of ['audience_comment', 'audience_question', 'comment_media_state']) {
      const rows = await adminSql`select 1 from ${adminSql(t)} where company_id = ${c.companyId}`
      expect(rows).toHaveLength(0)
    }
    await deleteTestUsers([c.userId])
  })
})

it('post A existe (sanidade do fixture)', () => {
  expect(postA).toBeTruthy()
})
