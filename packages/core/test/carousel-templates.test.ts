import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { DEFAULT_STYLE, renderHash, SYSTEM_TEMPLATE_IDS } from '@repo/render/hash'
import {
  ActionError,
  applyCarouselTemplate,
  cardRenderInfo,
  createCarouselTemplate,
  deleteCarouselTemplate,
  findTemplateRef,
  listCarouselTemplates,
  renderCarousel,
  resolveCardTemplate,
  setDefaultCarouselTemplate,
  updateCarouselTemplate,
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
const STYLE = { background: 'branco', accent: 'azul', font: 'inter' } as const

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
async function card(u: U, templateId: string | null = null) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, content, status, origin, carousel_template_id)
    values (${u.companyId}, 'C', 'instagram', 'carousel',
      ${adminSql.json({ slides: [{ id: 's_aaaaaaaa', title: 'Capa', body: 'x' }], cta: null, caption: null })}, 'script', 'web', ${templateId})
    returning id`
  return r!.id
}

describe('templates da company', () => {
  it('lista o sistema primeiro e depois os da company por nome', async () => {
    const u = await user()
    await createCarouselTemplate(deps(), ctxOf(u), { name: 'Zebra' })
    await createCarouselTemplate(deps(), ctxOf(u), { name: 'Azul' })
    const list = await listCarouselTemplates(deps(), ctxOf(u))
    expect(list.map((t) => [t.name, t.system])).toEqual([
      ['Clássico', true],
      ['Tweet', true],
      ['Azul', false],
      ['Zebra', false],
    ])
  })

  it('sistema não muda nem sai; nome repetido; visual e opções fora da lista', async () => {
    const u = await user()
    expect(await codeOf(updateCarouselTemplate(deps(), ctxOf(u), SYSTEM_TEMPLATE_IDS.classico, { name: 'X' }))).toBe('forbidden')
    expect(await codeOf(deleteCarouselTemplate(deps(), ctxOf(u), SYSTEM_TEMPLATE_IDS.tweet))).toBe('forbidden')
    await createCarouselTemplate(deps(), ctxOf(u), { name: 'Meu' })
    expect(await codeOf(createCarouselTemplate(deps(), ctxOf(u), { name: 'meu' }))).toBe('conflict')
    expect(await codeOf(createCarouselTemplate(deps(), ctxOf(u), { name: 'Neon', style: { ...STYLE, background: 'neon' as never } }))).toBe('invalid_body')
    expect(await codeOf(createCarouselTemplate(deps(), ctxOf(u), { name: 'Poppins', style: { ...STYLE, font: 'poppins' as never } }))).toBe('invalid_body')
    expect(await codeOf(createCarouselTemplate(deps(), ctxOf(u), { name: 'Dica', options: { cover_hint: 'x'.repeat(21) } }))).toBe('invalid_body')
    expect(await codeOf(createCarouselTemplate(deps(), ctxOf(u), { name: '  ' }))).toBe('invalid_body')
  })

  it('duplicar copia base, visual e opções', async () => {
    const u = await user()
    const base = await createCarouselTemplate(deps(), ctxOf(u), {
      name: 'Base',
      base: 'tweet',
      style: { background: 'preto', accent: 'rosa', font: 'lora' },
      options: { show_counter: false },
    })
    const copy = await createCarouselTemplate(deps(), ctxOf(u), { name: 'Cópia', fromTemplateId: base.id })
    expect(copy).toMatchObject({ base: 'tweet', style: { background: 'preto', accent: 'rosa', font: 'lora' }, options: { show_counter: false }, system: false })
    const fromSys = await createCarouselTemplate(deps(), ctxOf(u), { name: 'Do tweet', fromTemplateId: SYSTEM_TEMPLATE_IDS.tweet })
    expect(fromSys.base).toBe('tweet')
  })

  it('um padrão só; sistema não vira padrão; apagar conta os cards', async () => {
    const u = await user()
    const a = await createCarouselTemplate(deps(), ctxOf(u), { name: 'A' })
    const b = await createCarouselTemplate(deps(), ctxOf(u), { name: 'B' })
    await setDefaultCarouselTemplate(deps(), ctxOf(u), a.id)
    await setDefaultCarouselTemplate(deps(), ctxOf(u), b.id)
    const list = await listCarouselTemplates(deps(), ctxOf(u))
    expect(list.filter((t) => t.is_default).map((t) => t.name)).toEqual(['B'])
    expect(await codeOf(setDefaultCarouselTemplate(deps(), ctxOf(u), SYSTEM_TEMPLATE_IDS.classico))).toBe('invalid_args')
    await card(u, a.id)
    await card(u, a.id)
    expect(await deleteCarouselTemplate(deps(), ctxOf(u), a.id)).toEqual({ cards: 2 })
  })
})

describe('resolver e achar template', () => {
  it('card sem template: padrão da company, senão Clássico; template apagado cai no padrão (Review Focus 4)', async () => {
    const u = await user()
    const r = (id: string | null) => withUser(sql, u.userId, (tx) => resolveCardTemplate(tx, u.companyId, id))
    expect((await r(null)).id).toBe(SYSTEM_TEMPLATE_IDS.classico)
    const d = await createCarouselTemplate(deps(), ctxOf(u), { name: 'Padrão' })
    await setDefaultCarouselTemplate(deps(), ctxOf(u), d.id)
    expect((await r(null)).id).toBe(d.id)
    expect((await r(SYSTEM_TEMPLATE_IDS.tweet)).id).toBe(SYSTEM_TEMPLATE_IDS.tweet)
    expect((await r(randomUUID())).id).toBe(d.id)
  })

  it('acha por id, nome sem caixa ou apelido; de outra company é not_found com as opções (Review Focus 5)', async () => {
    const u = await user()
    const v = await user()
    const mine = await createCarouselTemplate(deps(), ctxOf(u), { name: 'Meu visual' })
    const theirs = await createCarouselTemplate(deps(), ctxOf(v), { name: 'Segredo' })
    const f = (ref: string) => withUser(sql, u.userId, (tx) => findTemplateRef(tx, u.companyId, ref))
    expect((await f('meu VISUAL')).id).toBe(mine.id)
    expect((await f('tweet')).id).toBe(SYSTEM_TEMPLATE_IDS.tweet)
    expect((await f(mine.id)).id).toBe(mine.id)
    const err = (await f('Segredo').catch((e) => e)) as ActionError
    expect(err.code).toBe('not_found')
    expect(err.data?.options).toEqual(['Clássico', 'Tweet', 'Meu visual'])
    expect(await codeOf(f(theirs.id))).toBe('not_found')
  })

  it('aplicar no card grava o template e a atividade', async () => {
    const u = await user()
    const id = await card(u)
    const out = await applyCarouselTemplate(deps(), { ...ctxOf(u), origin: 'mcp', originDetail: 'Claude' }, { cardId: id, template: 'tweet' })
    expect(out.template.id).toBe(SYSTEM_TEMPLATE_IDS.tweet)
    const [row] = await adminSql`select carousel_template_id from pipeline_card where id = ${id}`
    expect(row!.carousel_template_id).toBe(SYSTEM_TEMPLATE_IDS.tweet)
    const act = await adminSql`select action, origin_detail from card_activity where card_id = ${id}`
    expect(act).toEqual([{ action: 'template_applied', origin_detail: 'Claude' }])
  })
})

describe('render pelo template do card', () => {
  it('sem template no pedido usa o do card e manda o templateId', async () => {
    const u = await user()
    const t = await createCarouselTemplate(deps(), ctxOf(u), { name: 'Do card', base: 'tweet' })
    const id = await card(u, t.id)
    calls.length = 0
    const r = await renderCarousel(deps(), ctxOf(u), { cardId: id })
    expect(r).toMatchObject({ template: 'tweet', templateId: t.id, slideCount: 1 })
    expect(calls[0]).toMatchObject({ method: 'enqueueRenderCarousel', args: { cardId: id, template: 'tweet', templateId: t.id } })
    const act = await adminSql`select action from card_activity where card_id = ${id}`
    expect(act).toEqual([{ action: 'render_started' }])
  })

  it('render antigo com o visual migrado para "Meu visual" não fica desatualizado (Review Focus 2)', async () => {
    const u = await user()
    const style = { background: 'creme', accent: 'roxo', font: 'lora' } as const
    await adminSql`insert into carousel_template (company_id, name, base, style, is_default)
      values (${u.companyId}, 'Meu visual', 'classico', ${adminSql.json(style)}, true)`
    const id = await card(u)
    const hash = renderHash({ template: { base: 'classico', style, options: {} }, slides: [{ title: 'Capa', body: 'x' }], cta: null })
    await adminSql`insert into carousel_render (company_id, card_id, template, style, content_hash, slide_count, origin)
      values (${u.companyId}, ${id}, 'classico', ${adminSql.json(style)}, ${hash}, 1, 'web')`
    const [c] = await adminSql<{ content: unknown }[]>`select content from pipeline_card where id = ${id}`
    const info = await withUser(sql, u.userId, (tx) => cardRenderInfo(tx, u.companyId, { id, content: c!.content, carouselTemplateId: null }))
    expect(info?.stale).toBe(false)
  })

  it('render com template_id: editar aquele template ou trocar o do card desatualiza', async () => {
    const u = await user()
    const t = await createCarouselTemplate(deps(), ctxOf(u), { name: 'Do render' })
    const id = await card(u, t.id)
    const hash = renderHash({ template: { base: 'classico', style: DEFAULT_STYLE, options: {} }, slides: [{ title: 'Capa', body: 'x' }], cta: null })
    await adminSql`insert into carousel_render (company_id, card_id, template, template_id, style, content_hash, slide_count, origin)
      values (${u.companyId}, ${id}, 'classico', ${t.id}, ${adminSql.json({ ...DEFAULT_STYLE, options: {} })}, ${hash}, 1, 'web')`
    const info = async () => {
      const [c] = await adminSql<{ content: unknown; carousel_template_id: string | null }[]>`select content, carousel_template_id from pipeline_card where id = ${id}`
      return withUser(sql, u.userId, (tx) => cardRenderInfo(tx, u.companyId, { id, content: c!.content, carouselTemplateId: c!.carousel_template_id }))
    }
    expect((await info())!.stale).toBe(false)
    await updateCarouselTemplate(deps(), ctxOf(u), t.id, { options: { show_counter: false } })
    expect((await info())!.stale).toBe(true)
    await updateCarouselTemplate(deps(), ctxOf(u), t.id, { options: {} })
    expect((await info())!.stale).toBe(false)
    await adminSql`update pipeline_card set carousel_template_id = ${SYSTEM_TEMPLATE_IDS.tweet} where id = ${id}`
    expect((await info())!.stale).toBe(true)
  })

  it('render_carousel com outro template grava esse template no card', async () => {
    const u = await user()
    const id = await card(u)
    const r = await renderCarousel(deps(), ctxOf(u), { cardId: id, template: 'tweet' })
    expect(r.templateId).toBe(SYSTEM_TEMPLATE_IDS.tweet)
    const [c] = await adminSql`select carousel_template_id from pipeline_card where id = ${id}`
    expect(c!.carousel_template_id).toBe(SYSTEM_TEMPLATE_IDS.tweet)
  })

  it('apelido tweet/classico fica com o template da company daquela base (não perde as cores)', async () => {
    const u = await user()
    const escuro = await createCarouselTemplate(deps(), ctxOf(u), { name: 'Escuro', base: 'tweet', style: { background: 'preto', accent: 'rosa', font: 'lora' } })
    const meu = await createCarouselTemplate(deps(), ctxOf(u), { name: 'Meu visual' })
    await setDefaultCarouselTemplate(deps(), ctxOf(u), meu.id)
    const id = await card(u)
    expect((await renderCarousel(deps(), ctxOf(u), { cardId: id, template: 'tweet' })).templateId).toBe(escuro.id)
    expect((await renderCarousel(deps(), ctxOf(u), { cardId: id, template: 'classico' })).templateId).toBe(meu.id)
    const v = await user()
    const other = await card(v)
    expect((await renderCarousel(deps(), ctxOf(v), { cardId: other, template: 'tweet' })).templateId).toBe(SYSTEM_TEMPLATE_IDS.tweet)
    // Apelido sem caixa: "Tweet" e "TWEET" também são a base (e ficam com o da company).
    expect((await renderCarousel(deps(), ctxOf(u), { cardId: id, template: 'Tweet' })).templateId).toBe(escuro.id)
    expect((await renderCarousel(deps(), ctxOf(u), { cardId: id, template: 'CLÁSSICO' })).templateId).toBe(meu.id)
  })

  it('empate de nome: o template da company vence o do sistema', async () => {
    const u = await user()
    const mine = await createCarouselTemplate(deps(), ctxOf(u), { name: 'Clássico', style: { background: 'preto', accent: 'rosa', font: 'lora' } })
    const f = (ref: string) => withUser(sql, u.userId, (tx) => findTemplateRef(tx, u.companyId, ref))
    expect((await f('clássico')).id).toBe(mine.id)
  })
})

