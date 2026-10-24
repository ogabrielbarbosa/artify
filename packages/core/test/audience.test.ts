import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, creatorFor, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import {
  ActionError,
  collectComments,
  listAudienceQuestions,
  updateAudienceQuestion,
  type ActionDeps,
  type JobsPort,
  type RequestContext,
} from '../src/index.js'

type U = { userId: string; companyId: string }
let sql: Sql
const created: string[] = []
const calls: { method: string; args: any }[] = []
const jobs = new Proxy({} as JobsPort, {
  get: (_t, method: string) => async (args: unknown) => {
    calls.push({ method, args })
    return { jobId: randomUUID() }
  },
})
const deps = (): ActionDeps => ({ sql, jobs })

beforeAll(() => {
  sql = createSql(databaseUrl)
})
afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

async function user(): Promise<U> {
  const u = await createTestUser()
  created.push(u.userId)
  return u
}
const ctxOf = (u: U): RequestContext => ({
  userId: u.userId,
  companyId: u.companyId,
  isPlatformAdmin: false,
  actingAsAdmin: false,
  origin: 'web',
  originDetail: null,
})
const codeOf = async (p: Promise<unknown>) => ((await p.catch((e) => e)) as ActionError).code

async function ownIg(u: U) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into account (company_id, creator_id, kind, platform, handle, origin)
    values (${u.companyId}, ${await creatorFor(u.companyId, 'own')}, 'own', 'instagram', ${`h${Date.now()}`}, 'web') returning id`
  return r!.id
}
async function connect(u: U, accountId: string, scopes: string[]) {
  await adminSql`
    insert into platform_connection (company_id, platform, account_id, external_user_id, scopes, token_ciphertext,
      token_key_id, expires_at, origin)
    values (${u.companyId}, 'instagram', ${accountId}, ${`ext-${randomUUID()}`}, ${scopes}, 'v1.k.iv.ct.tag', 'k',
      now() + interval '30 days', 'web')`
}
async function question(u: U, o: { text?: string; status?: string; kind?: string; mentions?: number } = {}) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into audience_question (company_id, platform, text, kind, mentions, likes, first_seen, last_seen, status, examples)
    values (${u.companyId}, 'instagram', ${o.text ?? 'Como conectar no WhatsApp?'}, ${o.kind ?? 'question'}, ${o.mentions ?? 3}, 7,
      now() - interval '2 days', now(), ${o.status ?? 'open'},
      ${adminSql.json([{ comment_id: 'c1', post_id: null, excerpt: 'como faz no zap?', like_count: 4 }])})
    returning id`
  return r!.id
}
async function card(u: U) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, status, origin)
    values (${u.companyId}, 'Card', 'instagram', 'reel', 'idea', 'web') returning id`
  return r!.id
}

describe('listAudienceQuestions', () => {
  it('sem conexão: connected=false e as perguntas da company por menções', async () => {
    const u = await user()
    await question(u, { text: 'A', mentions: 2 })
    await question(u, { text: 'B', mentions: 9 })
    await question(u, { text: 'C', status: 'dismissed' })
    const other = await user()
    await question(other, { text: 'Outra' })
    const r = await listAudienceQuestions(deps(), ctxOf(u))
    expect(r.connection).toEqual({ connected: false, has_comments_scope: false, last_collected_at: null })
    expect(r.questions.map((q) => q.text)).toEqual(['B', 'A'])
    expect(r.questions[0]!.examples[0]!.excerpt).toBe('como faz no zap?')
    expect((await listAudienceQuestions(deps(), ctxOf(u), { status: 'dismissed' })).questions.map((q) => q.text)).toEqual(['C'])
    expect(await codeOf(listAudienceQuestions(deps(), ctxOf(u), { limit: 51 }))).toBe('invalid_args')
  })

  it('com conexão e escopo; última leitura do job succeeded', async () => {
    const u = await user()
    const acc = await ownIg(u)
    await connect(u, acc, ['instagram_business_manage_comments'])
    await adminSql`
      insert into job (company_id, kind, account_id, status, finished_at, origin)
      values (${u.companyId}, 'collect_comments', ${acc}, 'succeeded', '2026-10-22T06:00:00Z', 'automation')`
    const r = await listAudienceQuestions(deps(), ctxOf(u))
    expect(r.connection).toEqual({ connected: true, has_comments_scope: true, last_collected_at: '2026-10-22T06:00:00.000Z' })
  })
})

describe('updateAudienceQuestion', () => {
  it('used com card grava o card; open limpa; dismissed', async () => {
    const u = await user()
    const q = await question(u)
    const c = await card(u)
    const used = await updateAudienceQuestion(deps(), ctxOf(u), { questionId: q, status: 'used', cardId: c })
    expect(used).toMatchObject({ status: 'used', used_card_id: c })
    const [row] = await adminSql`select status_changed_by, status_changed_at from audience_question where id = ${q}`
    expect(row!.status_changed_by).toBe(u.userId)
    expect(row!.status_changed_at).not.toBeNull()
    expect(await updateAudienceQuestion(deps(), ctxOf(u), { questionId: q, status: 'open' })).toMatchObject({
      status: 'open',
      used_card_id: null,
    })
    expect((await updateAudienceQuestion(deps(), ctxOf(u), { questionId: q, status: 'dismissed' })).status).toBe('dismissed')
  })

  it('erros: card sem used, card de outra company, pergunta de outra company, id inválido', async () => {
    const u = await user()
    const other = await user()
    const q = await question(u)
    const c = await card(u)
    expect(await codeOf(updateAudienceQuestion(deps(), ctxOf(u), { questionId: q, status: 'open', cardId: c }))).toBe('invalid_args')
    const otherCard = await card(other)
    expect(await codeOf(updateAudienceQuestion(deps(), ctxOf(u), { questionId: q, status: 'used', cardId: otherCard }))).toBe(
      'not_found',
    )
    const otherQ = await question(other)
    expect(await codeOf(updateAudienceQuestion(deps(), ctxOf(u), { questionId: otherQ, status: 'dismissed' }))).toBe('not_found')
    expect(await codeOf(updateAudienceQuestion(deps(), ctxOf(u), { questionId: 'nope', status: 'dismissed' }))).toBe('not_found')
  })
})

describe('collectComments', () => {
  it('sem conexão com escopo → conflict; com → enfileira com a origem', async () => {
    const u = await user()
    const acc = await ownIg(u)
    const err = (await collectComments(deps(), ctxOf(u)).catch((e) => e)) as ActionError
    expect(err.code).toBe('conflict')
    expect(err.detail).toBe('conecte o Instagram em Conexões → Minhas redes')
    await connect(u, acc, ['instagram_business_basic'])
    expect(await codeOf(collectComments(deps(), ctxOf(u)))).toBe('conflict')
    await adminSql`update platform_connection set scopes = '{instagram_business_manage_comments}' where account_id = ${acc}`
    calls.length = 0
    const { jobId } = await collectComments(deps(), ctxOf(u))
    expect(jobId).toBeTruthy()
    expect(calls).toEqual([
      {
        method: 'enqueueCollectComments',
        args: { companyId: u.companyId, accountId: acc, origin: 'web', originDetail: null, createdBy: u.userId },
      },
    ])
  })
})
