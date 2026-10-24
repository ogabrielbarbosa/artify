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
  getCarouselStyle,
  renderCarousel,
  updateCarouselStyle,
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

  it('mídia subida à mão exige replace; template padrão da company; origem do ctx', async () => {
    const u = await user()
    const c = await card(u)
    await adminSql`
      insert into card_media (company_id, card_id, kind, path, mime, bytes, position, status, origin)
      values (${u.companyId}, ${c}, 'image', ${`${u.companyId}/${c}/a.jpg`}, 'image/jpeg', 10, 0, 'ready', 'web'),
             (${u.companyId}, ${c}, 'image', ${`${u.companyId}/${c}/b.jpg`}, 'image/jpeg', 10, 1, 'ready', 'web')`
    const err = (await renderCarousel(deps(), ctxOf(u), { cardId: c }).catch((e) => e)) as ActionError
    expect(err.code).toBe('conflict')
    expect(err.detail).toBe('o card tem 2 imagens enviadas; gere com replace para substituir')
    const t = await createCarouselTemplate(deps(), ctxOf(u), { name: 'Tweet da casa', base: 'tweet' })
    await setDefaultCarouselTemplate(deps(), ctxOf(u), t.id)
    calls.length = 0
    const r = await renderCarousel(deps(), ctxOf(u), { cardId: c, replace: true })
    expect(r).toMatchObject({ slideCount: 3, template: 'tweet' })
    expect(calls).toEqual([
      {
        method: 'enqueueRenderCarousel',
        args: { companyId: u.companyId, cardId: c, template: 'tweet', templateId: t.id, replace: true, origin: 'mcp', originDetail: 'Claude', createdBy: u.userId },
      },
    ])
    expect((await renderCarousel(deps(), ctxOf(u), { cardId: c, replace: true, template: 'classico' })).template).toBe('classico')
  })
})

describe('visual do carrossel', () => {
  it('padrões sem linha; upsert com updated_by; valor fora da lista → invalid_body', async () => {
    const u = await user()
    expect(await getCarouselStyle(deps(), ctxOf(u))).toEqual({ default_template: 'classico', background: 'branco', accent: 'azul', font: 'inter' })
    expect(await updateCarouselStyle(deps(), ctxOf(u), { background: 'preto', font: 'lora' })).toEqual({
      default_template: 'classico',
      background: 'preto',
      accent: 'azul',
      font: 'lora',
    })
    const [row] = await adminSql`select updated_by from carousel_style where company_id = ${u.companyId}`
    expect(row!.updated_by).toBe(u.userId)
    expect(await codeOf(updateCarouselStyle(deps(), ctxOf(u), { accent: 'dourado' }))).toBe('invalid_body')
    expect(await codeOf(updateCarouselStyle(deps(), ctxOf(u), {}))).toBe('invalid_body')
  })
})

describe('cardRenderInfo', () => {
  it('stale muda quando o slide ou o visual mudam', async () => {
    const u = await user()
    const content = { slides: slides(2), cta: 'Comenta', caption: null }
    const c = await card(u, { content })
    const hash = renderHash({ template: { base: 'classico', style: { background: 'branco', accent: 'azul', font: 'inter' }, options: {} }, slides: content.slides, cta: 'Comenta' })
    await adminSql`
      insert into carousel_render (company_id, card_id, template, style, content_hash, slide_count, warnings, origin)
      values (${u.companyId}, ${c}, 'classico', '{}'::jsonb, ${hash}, 2, ${adminSql.json([{ slide: 2, code: 'body_truncated' }])}, 'web')`
    const info = (cc: unknown) => withUser(sql, u.userId, (tx) => cardRenderInfo(tx, u.companyId, { id: c, content: cc, carouselTemplateId: null }))
    expect(await info(content)).toMatchObject({ template: 'classico', slide_count: 2, stale: false, warnings: [{ slide: 2, code: 'body_truncated' }] })
    expect((await info({ ...content, slides: slides(2, { body: 'Outro' }) }))!.stale).toBe(true)
    // H: o visual vem do template padrão da company (o `carousel_style` não conta mais).
    const t = await createCarouselTemplate(deps(), ctxOf(u), { name: 'Verde', style: { background: 'branco', accent: 'verde', font: 'inter' } })
    await setDefaultCarouselTemplate(deps(), ctxOf(u), t.id)
    expect((await info(content))!.stale).toBe(true)
  })
})
