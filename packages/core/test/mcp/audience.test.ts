import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, creatorFor, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { makeCaller, type U } from './helpers.js'

let sql: Sql
let call: ReturnType<typeof makeCaller>
const created: string[] = []

beforeAll(() => {
  sql = createSql(databaseUrl)
  call = makeCaller(sql)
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
async function question(u: U, text: string, mentions: number) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into audience_question (company_id, platform, text, kind, mentions, likes, first_seen, last_seen, examples)
    values (${u.companyId}, 'instagram', ${text}, 'question', ${mentions}, 48, '2026-10-20T12:00:00Z', '2026-10-22T12:00:00Z',
      ${adminSql.json([
        { comment_id: 'a', post_id: null, excerpt: 'como liga no zap?', like_count: 9 },
        { comment_id: 'b', post_id: null, excerpt: 'ensina whatsapp', like_count: 3 },
        { comment_id: 'c', post_id: null, excerpt: 'terceiro trecho', like_count: 1 },
      ])})
    returning id`
  return r!.id
}

describe('list_audience_questions', () => {
  it('lista numerada com menções, data e até 2 trechos; sem conexão orienta Conexões → Minhas redes', async () => {
    const u = await user()
    await question(u, 'Como conectar o Claude no WhatsApp?', 12)
    const res = await call('list_audience_questions', {}, u)
    expect(res.isError).toBeFalsy()
    const text = res.content[0].text
    expect(text).toContain('Conexões → Minhas redes')
    expect(text).toContain('1. [pergunta] Como conectar o Claude no WhatsApp? · 12 menções · última em 22/10')
    expect(text).toContain('"como liga no zap?"')
    expect(text).toContain('"ensina whatsapp"')
    expect(text).not.toContain('terceiro trecho')
    const data = res.structuredContent as any
    expect(data.connection.connected).toBe(false)
    expect(data.questions[0]).toMatchObject({ text: 'Como conectar o Claude no WhatsApp?', mentions: 12, likes: 48, status: 'open' })
    expect(data.questions[0].examples[0]).toEqual({ excerpt: 'como liga no zap?', post_id: null, like_count: 9 })
  })
})

describe('update_audience_question', () => {
  it('marca usada com o card', async () => {
    const u = await user()
    const q = await question(u, 'Faz um vídeo sobre MCP', 3)
    const [c] = await adminSql<{ id: string }[]>`
      insert into pipeline_card (company_id, title, platform, format, status, origin)
      values (${u.companyId}, 'MCP', 'instagram', 'reel', 'idea', 'mcp') returning id`
    const res = await call('update_audience_question', { question_id: q, status: 'used', card_id: c!.id }, u)
    expect(res.isError).toBeFalsy()
    expect((res.structuredContent as any).question).toMatchObject({ status: 'used', used_card_id: c!.id })
    const bad = await call('update_audience_question', { question_id: q, status: 'open', card_id: c!.id }, u)
    expect(bad._meta.code).toBe('invalid_args')
    const missing = await call('update_audience_question', { question_id: randomUUID(), status: 'dismissed' }, u)
    expect(missing._meta.code).toBe('not_found')
    void creatorFor
  })
})
