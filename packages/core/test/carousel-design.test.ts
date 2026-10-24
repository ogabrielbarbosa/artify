import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { DEFAULT_DESIGN } from '@repo/render/hash'
import { ActionError, setCarouselDesign, type ActionDeps, type JobsPort, type RequestContext } from '../src/index.js'

type U = { userId: string; companyId: string }
let sql: Sql
const created: string[] = []
const jobs = new Proxy({} as JobsPort, { get: () => async () => ({ jobId: randomUUID() }) })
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
  origin: 'mcp',
  originDetail: 'Claude',
})
const codeOf = async (p: Promise<unknown>) => ((await p.catch((e) => e)) as ActionError).code

async function card(u: U, publish?: string) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, content, status, origin)
    values (${u.companyId}, 'Meu carrossel', 'instagram', 'carousel',
      ${adminSql.json({ slides: [{ id: 's_aaaaaaaa', title: 'Um', body: '' }], cta: null, caption: null } as never)}, 'script', 'web')
    returning id`
  if (publish) {
    await adminSql`update pipeline_card set publish_status = ${publish}, auto_publish = true, planned_for = now() + interval '1 day' where id = ${r!.id}`
  }
  return r!.id
}
const look = async (u: U) =>
  (await adminSql<{ design: unknown }[]>`select design from carousel_look where company_id = ${u.companyId}`)[0]?.design
const override = async (id: string) =>
  (await adminSql<{ d: unknown }[]>`select carousel_design as d from pipeline_card where id = ${id}`)[0]!.d
const activities = async (id: string) =>
  adminSql<{ action: string; fields: string[] }[]>`select action, fields from card_activity where card_id = ${id} and action = 'design_set'`

describe('setCarouselDesign', () => {
  it('sem marca e sem override, o efetivo é o padrão', async () => {
    const u = await user()
    const id = await card(u)
    const r = await setCarouselDesign(deps(), ctxOf(u), { cardId: id, scope: 'card', patch: {} })
    expect(r.effective).toEqual(DEFAULT_DESIGN)
    expect(r.override).toBeNull()
  })

  it('company grava só o que difere do padrão', async () => {
    const u = await user()
    await setCarouselDesign(deps(), ctxOf(u), { scope: 'company', patch: { accent: '#FF0000' } })
    expect(await look(u)).toEqual({ accent: '#FF0000' })
    const r = await setCarouselDesign(deps(), ctxOf(u), { scope: 'company', patch: { overlay: 10 } })
    expect(r.brand.accent).toBe('#FF0000')
    expect(await look(u)).toEqual({ accent: '#FF0000', overlay: 10 })
  })

  it('card igual à marca vira override nulo; overlay vira override; reset limpa', async () => {
    const u = await user()
    const id = await card(u)
    await setCarouselDesign(deps(), ctxOf(u), { scope: 'company', patch: { accent: '#FF0000' } })
    let r = await setCarouselDesign(deps(), ctxOf(u), { cardId: id, scope: 'card', patch: { accent: '#FF0000' } })
    expect(r.override).toBeNull()
    expect(await override(id)).toBeNull()
    r = await setCarouselDesign(deps(), ctxOf(u), { cardId: id, scope: 'card', patch: { overlay: 10 } })
    expect(r.override).toEqual({ overlay: 10 })
    expect(r.effective).toMatchObject({ accent: '#FF0000', overlay: 10 })
    expect(await override(id)).toEqual({ overlay: 10 })
    r = await setCarouselDesign(deps(), ctxOf(u), { cardId: id, scope: 'card', reset: true })
    expect(r.override).toBeNull()
    expect(await override(id)).toBeNull()
    expect((await activities(id)).length).toBeGreaterThanOrEqual(2)
  })

  it('promote move o override para a marca', async () => {
    const u = await user()
    const id = await card(u)
    await setCarouselDesign(deps(), ctxOf(u), { cardId: id, scope: 'card', patch: { overlay: 10 } })
    const r = await setCarouselDesign(deps(), ctxOf(u), { cardId: id, scope: 'company', promote: true })
    expect(r.brand.overlay).toBe(10)
    expect(r.override).toBeNull()
    expect(await override(id)).toBeNull()
    expect(await look(u)).toEqual({ overlay: 10 })
    const acts = await activities(id)
    expect(acts.some((a) => a.fields.includes('promote'))).toBe(true)
  })

  it('valor inválido, patch que não é objeto e contraste', async () => {
    const u = await user()
    const id = await card(u)
    const err = (await setCarouselDesign(deps(), ctxOf(u), { cardId: id, scope: 'card', patch: { title_size: 10 } }).catch((e) => e)) as ActionError
    expect(err.code).toBe('invalid_args')
    expect(String(err.detail ?? err.message)).toContain('design.title_size')
    expect(await codeOf(setCarouselDesign(deps(), ctxOf(u), { cardId: id, scope: 'card', patch: 'x' }))).toBe('invalid_args')
    expect(await codeOf(setCarouselDesign(deps(), ctxOf(u), { scope: 'card', patch: {} }))).toBe('missing_argument')
    const r = await setCarouselDesign(deps(), ctxOf(u), { cardId: id, scope: 'card', patch: { text: '#FFFFFF' } })
    expect(r.warnings.map((w) => w.code)).toEqual(['low_contrast'])
  })

  it('outra company é not_found; publicado é conflict', async () => {
    const u = await user()
    const o = await user()
    const id = await card(o)
    expect(await codeOf(setCarouselDesign(deps(), ctxOf(u), { cardId: id, scope: 'card', patch: {} }))).toBe('not_found')
    const pub = await card(u, 'published')
    expect(await codeOf(setCarouselDesign(deps(), ctxOf(u), { cardId: pub, scope: 'card', patch: { overlay: 5 } }))).toBe('conflict')
  })
})
