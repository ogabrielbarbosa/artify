import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import {
  ActionError,
  CarouselContent,
  createPipelineCard,
  newSlideId,
  normalizeSlides,
  parseContent,
  updatePipelineCard,
  type ActionDeps,
  type JobsPort,
  type RequestContext,
} from '../src/index.js'

type U = { userId: string; companyId: string }
let sql: Sql
const created: string[] = []
const jobs = new Proxy({} as JobsPort, { get: () => async () => ({ jobId: randomUUID() }) })
const deps = (): ActionDeps => ({ sql, jobs })
const ID = /^s_[0-9a-z]{8}$/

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
const ctxOf = (u: U, origin: RequestContext['origin'] = 'mcp'): RequestContext => ({
  userId: u.userId,
  companyId: u.companyId,
  isPlatformAdmin: false,
  actingAsAdmin: false,
  origin,
  originDetail: origin === 'mcp' ? 'Claude' : null,
})
const activity = (cardId: string) =>
  adminSql<{ action: string; fields: string[]; origin: string; origin_detail: string | null }[]>`
    select action, fields, origin, origin_detail from card_activity where card_id = ${cardId} order by id`

describe('normalizeSlides', () => {
  it('dá id a quem não tem e a quem repete; mantém os válidos', () => {
    const out = normalizeSlides([
      { title: 'a', body: '' },
      { id: 's_aaaaaaaa', title: 'b', body: '' },
      { id: 's_aaaaaaaa', title: 'c', body: '' },
    ])
    expect(out.map((s) => s.id)).toHaveLength(3)
    for (const s of out) expect(s.id).toMatch(ID)
    expect(out[1]!.id).toBe('s_aaaaaaaa')
    expect(out[2]!.id).not.toBe('s_aaaaaaaa')
    expect(newSlideId()).toMatch(ID)
  })

  it('id fora do formato é recusado pelo schema', () => {
    let err: unknown
    try {
      parseContent('carousel', { slides: [{ id: 'xx', title: '', body: '' }] })
    } catch (e) {
      err = e
    }
    expect((err as ActionError).code).toBe('invalid_content')
    expect((err as ActionError).message).toContain('slides.0.id')
    expect(CarouselContent.safeParse({ slides: [{ title: 'a', body: 'b' }] }).success).toBe(true)
  })
})

describe('cards com slides', () => {
  it('criar carrossel dá id a todo slide; reel não ganha nada', async () => {
    const u = await user()
    const c = await createPipelineCard(deps(), ctxOf(u), {
      title: 'Carrossel',
      platform: 'instagram',
      format: 'carousel',
      content: { slides: [{ title: 'a', body: '' }, { title: 'b', body: '' }] },
    })
    const ids = (c.content as { slides: { id: string }[] }).slides.map((s) => s.id)
    expect(ids.every((i) => ID.test(i))).toBe(true)
    const doc = await createPipelineCard(deps(), ctxOf(u), {
      title: 'Doc',
      platform: 'linkedin',
      format: 'document',
      content: { slides: [{ title: 'a', body: '' }] },
    })
    expect((doc.content as { slides: { id: string }[] }).slides[0]!.id).toMatch(ID)
    const reel = await createPipelineCard(deps(), ctxOf(u), { title: 'Reel', platform: 'instagram', format: 'reel' })
    expect(JSON.stringify(reel.content)).not.toContain('"id"')
  })

  it('update mantém os ids enviados e cria os que faltam; grava slides_replaced só do MCP', async () => {
    const u = await user()
    const c = await createPipelineCard(deps(), ctxOf(u, 'web'), {
      title: 'Carrossel',
      platform: 'instagram',
      format: 'carousel',
      content: { slides: [{ title: 'a', body: '' }] },
    })
    const first = (c.content as { slides: { id: string }[] }).slides[0]!.id
    const up = await updatePipelineCard(deps(), ctxOf(u), c.id, {
      content: { slides: [{ id: first, title: 'a2', body: '' }, { title: 'novo', body: '' }] },
    })
    const s = (up.content as { slides: { id: string; title: string }[] }).slides
    expect(s[0]).toMatchObject({ id: first, title: 'a2' })
    expect(s[1]!.id).toMatch(ID)
    expect(s[1]!.id).not.toBe(first)
    await updatePipelineCard(deps(), ctxOf(u), c.id, { content: { cta: 'Comenta', caption: 'Legenda' } })
    await updatePipelineCard(deps(), ctxOf(u, 'web'), c.id, { content: { cta: 'Outro' } })
    expect(await activity(c.id)).toEqual([
      { action: 'slides_replaced', fields: ['slides'], origin: 'mcp', origin_detail: 'Claude' },
      { action: 'meta_set', fields: ['cta', 'caption'], origin: 'mcp', origin_detail: 'Claude' },
    ])
  })

  it('card antigo sem id ganha id na primeira escrita (Review Focus 1)', async () => {
    const u = await user()
    const [r] = await adminSql<{ id: string }[]>`
      insert into pipeline_card (company_id, title, platform, format, content, status, origin)
      values (${u.companyId}, 'Velho', 'instagram', 'carousel', ${adminSql.json({ slides: [{ title: 'x', body: 'y' }], cta: null, caption: null })}, 'script', 'web')
      returning id`
    const up = await updatePipelineCard(deps(), ctxOf(u, 'web'), r!.id, { content: { cta: 'Comenta' } })
    expect((up.content as { slides: { id: string }[] }).slides[0]!.id).toMatch(ID)
  })
})
