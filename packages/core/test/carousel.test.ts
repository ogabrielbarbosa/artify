import { DEFAULT_DESIGN } from '@repo/render/hash'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { renderHash } from '@repo/render/hash'
import {
  ActionError,
  cardRenderInfo,
  createCarouselTemplate,
  setDefaultCarouselTemplate,
  updateCarouselTemplate,
  renderCarousel,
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
  origin: 'mcp',
  originDetail: 'Claude',
})
const codeOf = async (p: Promise<unknown>) => ((await p.catch((e) => e)) as ActionError).code
const slides = (n: number, o: { title?: string; body?: string } = {}) =>
  Array.from({ length: n }, (_, i) => ({ title: o.title ?? `Slide ${i + 1}`, body: o.body ?? 'Texto' }))

async function card(u: U, o: { platform?: string; format?: string; content?: unknown; publish?: string } = {}) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, content, status, origin)
    values (${u.companyId}, 'C', ${o.platform ?? 'instagram'}, ${o.format ?? 'carousel'},
      ${adminSql.json((o.content ?? { slides: slides(3), cta: null, caption: null }) as never)}, 'script', 'web') returning id`
  if (o.publish) {
    await adminSql`update pipeline_card set publish_status = ${o.publish}, auto_publish = true, planned_for = now() + interval '1 day' where id = ${r!.id}`
  }
  return r!.id
}

describe('renderCarousel', () => {
  it('erros de validação', async () => {
    const u = await user()
    const other = await user()
    const ctx = ctxOf(u)
    expect(await codeOf(renderCarousel(deps(), ctx, { cardId: await card(other) }))).toBe('not_found')
    expect(await codeOf(renderCarousel(deps(), ctx, { cardId: await card(u, { format: 'reel', content: {} }) }))).toBe('invalid_format')
    for (const content of [
      { slides: [] },
      { slides: slides(21) },
      { slides: [...slides(2), { title: ' ', body: '' }] },
      { slides: slides(1, { title: 'x'.repeat(201) }) },
      { slides: slides(1, { body: 'x'.repeat(1201) }) },
    ]) {
      expect(await codeOf(renderCarousel(deps(), ctx, { cardId: await card(u, { content }) }))).toBe('invalid_content')
    }
    const err = (await renderCarousel(deps(), ctx, { cardId: await card(u, { content: { slides: [...slides(2), { title: 'a', body: 'x'.repeat(1201) }] } }) }).catch(
      (e) => e,
    )) as ActionError
    expect(err.detail).toContain('slides.2.body')
    expect(await codeOf(renderCarousel(deps(), ctx, { cardId: await card(u, { platform: 'linkedin', format: 'document', content: { slides: slides(50) } }) }))).not.toBe(
      'invalid_content',
    )
    expect(await codeOf(renderCarousel(deps(), ctx, { cardId: await card(u, { platform: 'linkedin', format: 'document', content: { slides: slides(51) } }) }))).toBe(
      'invalid_content',
    )
    expect(await codeOf(renderCarousel(deps(), ctx, { cardId: await card(u, { publish: 'scheduled' }) }))).toBe('conflict')
  })

  it('mídia subida à mão exige replace; design efetivo (marca + card) no payload; origem do ctx', async () => {
    const u = await user()
    const c = await card(u)
    await adminSql`
      insert into card_media (company_id, card_id, kind, path, mime, bytes, position, status, origin)
      values (${u.companyId}, ${c}, 'image', ${`${u.companyId}/${c}/a.jpg`}, 'image/jpeg', 10, 0, 'ready', 'web'),
             (${u.companyId}, ${c}, 'image', ${`${u.companyId}/${c}/b.jpg`}, 'image/jpeg', 10, 1, 'ready', 'web')`
    const err = (await renderCarousel(deps(), ctxOf(u), { cardId: c }).catch((e) => e)) as ActionError
    expect(err.code).toBe('conflict')
    expect(err.detail).toBe('o card tem 2 imagens enviadas; gere com replace para substituir')
    await adminSql`insert into carousel_look (company_id, design) values (${u.companyId}, ${adminSql.json({ background: '#111111' })})`
    await adminSql`update pipeline_card set carousel_design = ${adminSql.json({ accent: '#00FF00' })} where id = ${c}`
    calls.length = 0
    const r = await renderCarousel(deps(), ctxOf(u), { cardId: c, replace: true })
    expect(r.slideCount).toBe(3)
    expect(calls).toEqual([
      {
        method: 'enqueueRenderCarousel',
        args: { companyId: u.companyId, cardId: c, design: { ...DEFAULT_DESIGN, background: '#111111', accent: '#00FF00' }, replace: true, origin: 'mcp', originDetail: 'Claude', createdBy: u.userId },
      },
    ])
  })
})

describe('cardRenderInfo', () => {
  it('render legado: stale muda com o slide, não com o padrão da company (compara com o visual gravado)', async () => {
    const u = await user()
    const content = { slides: slides(2), cta: 'Comenta', caption: null }
    const c = await card(u, { content })
    const style = { background: 'branco', accent: 'azul', font: 'inter' } as const
    const hash = renderHash({ template: { base: 'classico', style, options: {} }, slides: content.slides, cta: 'Comenta' })
    await adminSql`
      insert into carousel_render (company_id, card_id, template, style, content_hash, slide_count, warnings, origin)
      values (${u.companyId}, ${c}, 'classico', ${adminSql.json(style)}, ${hash}, 2, ${adminSql.json([{ slide: 2, code: 'body_truncated' }])}, 'web')`
    const info = (cc: unknown) => withUser(sql, u.userId, (tx) => cardRenderInfo(tx, u.companyId, { id: c, content: cc, carouselTemplateId: null }))
    expect(await info(content)).toMatchObject({ template: 'classico', slide_count: 2, stale: false, warnings: [{ slide: 2, code: 'body_truncated' }] })
    expect((await info({ ...content, slides: slides(2, { body: 'Outro' }) }))!.stale).toBe(true)
    // "Meu visual" da migration (criado depois do render, nunca editado): segue atualizado.
    const [mv] = await adminSql<{ id: string }[]>`
      insert into carousel_template (company_id, name, base, style, is_default)
      values (${u.companyId}, 'Meu visual', 'classico', ${adminSql.json(style)}, true) returning id`
    expect((await info(content))!.stale).toBe(false)
    // Editar o "Meu visual" depois do render desatualiza.
    await updateCarouselTemplate(deps(), ctxOf(u), mv!.id, { style: { ...style, accent: 'verde' } })
    expect((await info(content))!.stale).toBe(true)
  })

  it('render legado: trocar o padrão da company depois do render desatualiza', async () => {
    const u = await user()
    const content = { slides: slides(1), cta: null, caption: null }
    const c = await card(u, { content })
    const style = { background: 'branco', accent: 'azul', font: 'inter' } as const
    const hash = renderHash({ template: { base: 'classico', style, options: {} }, slides: content.slides, cta: null })
    await adminSql`insert into carousel_render (company_id, card_id, template, style, content_hash, slide_count, origin)
      values (${u.companyId}, ${c}, 'classico', ${adminSql.json(style)}, ${hash}, 1, 'web')`
    const info = () => withUser(sql, u.userId, (tx) => cardRenderInfo(tx, u.companyId, { id: c, content, carouselTemplateId: null }))
    expect((await info())!.stale).toBe(false)
    const t = await createCarouselTemplate(deps(), ctxOf(u), { name: 'Verde', style: { background: 'branco', accent: 'verde', font: 'inter' } })
    await setDefaultCarouselTemplate(deps(), ctxOf(u), t.id)
    expect((await info())!.stale).toBe(true)
  })
})
