import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { SYSTEM_TEMPLATE_IDS } from '@repo/render/hash'
import {
  ActionError,
  cardEditorUrl,
  createCarouselFromCard,
  getCarouselKit,
  removeCarouselSlide,
  setCarouselMeta,
  setCarouselSlide,
  type ActionDeps,
  type JobsPort,
  type RequestContext,
} from '../src/index.js'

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
const ctxOf = (u: U, origin: RequestContext['origin'] = 'mcp'): RequestContext => ({
  userId: u.userId,
  companyId: u.companyId,
  isPlatformAdmin: false,
  actingAsAdmin: false,
  origin,
  originDetail: origin === 'mcp' ? 'Claude' : null,
})
const codeOf = async (p: Promise<unknown>) => ((await p.catch((e) => e)) as ActionError).code
const S = (id: string, title: string, body = '') => ({ id, title, body })

async function card(u: U, o: { platform?: string; format?: string; slides?: unknown[]; publish?: string; research?: string } = {}) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, content, status, origin, research)
    values (${u.companyId}, 'Meu carrossel', ${o.platform ?? 'instagram'}, ${o.format ?? 'carousel'},
      ${adminSql.json({ slides: o.slides ?? [S('s_aaaaaaaa', 'Um'), S('s_bbbbbbbb', 'Dois')], cta: null, caption: null } as never)},
      'script', 'web', ${o.research ?? ''})
    returning id`
  if (o.publish) {
    await adminSql`update pipeline_card set publish_status = ${o.publish}, auto_publish = true, planned_for = now() + interval '1 day' where id = ${r!.id}`
  }
  return r!.id
}
const slidesOfCard = async (id: string) => {
  const [r] = await adminSql<{ content: { slides: { id: string; title: string; body: string }[]; cta: string | null } }[]>`
    select content from pipeline_card where id = ${id}`
  return r!.content
}
const activity = (id: string) =>
  adminSql<{ action: string; slide_id: string | null; fields: string[]; origin_detail: string | null }[]>`
    select action, slide_id, fields, origin_detail from card_activity where card_id = ${id} order by id`

describe('setCarouselSlide', () => {
  it('cria no fim e na posição 1; patch de um campo; move', async () => {
    const u = await user()
    const id = await card(u)
    const end = await setCarouselSlide(deps(), ctxOf(u), { cardId: id, title: 'Três', body: 'x' })
    expect(end).toMatchObject({ slide: { position: 3, title: 'Três', body: 'x' }, total: 3, fit: [] })
    expect(end.slide.id).toMatch(/^s_[0-9a-z]{8}$/)
    const first = await setCarouselSlide(deps(), ctxOf(u), { cardId: id, position: 1, title: 'Zero' })
    expect(first.slide).toMatchObject({ position: 1, title: 'Zero', body: '' })
    expect((await slidesOfCard(id)).slides.map((s) => s.title)).toEqual(['Zero', 'Um', 'Dois', 'Três'])
    await setCarouselSlide(deps(), ctxOf(u), { cardId: id, slideId: 's_aaaaaaaa', body: 'corpo' })
    expect((await slidesOfCard(id)).slides[1]).toEqual(S('s_aaaaaaaa', 'Um', 'corpo'))
    const moved = await setCarouselSlide(deps(), ctxOf(u), { cardId: id, slideId: 's_aaaaaaaa', position: 4 })
    expect(moved.slide.position).toBe(4)
    expect((await slidesOfCard(id)).slides.map((s) => s.title)).toEqual(['Zero', 'Dois', 'Três', 'Um'])
    expect((await activity(id)).map((a) => [a.action, a.fields])).toEqual([
      ['slide_added', ['title', 'body']],
      ['slide_added', ['title']],
      ['slide_set', ['body']],
      ['slide_moved', []],
    ])
    expect((await activity(id))[0]!.origin_detail).toBe('Claude')
  })

  it('erros: slide inexistente, limites, formato, publicação, outra company', async () => {
    const u = await user()
    const v = await user()
    const id = await card(u)
    expect(await codeOf(setCarouselSlide(deps(), ctxOf(u), { cardId: id, slideId: 's_zzzzzzzz', title: 'x' }))).toBe('not_found')
    expect(await codeOf(setCarouselSlide(deps(), ctxOf(u), { cardId: id, title: 'x'.repeat(201) }))).toBe('invalid_content')
    const full = await card(u, { slides: Array.from({ length: 20 }, (_, i) => S(`s_${String(i).padStart(8, '0')}`, `S${i}`)) })
    const err = (await setCarouselSlide(deps(), ctxOf(u), { cardId: full, title: 'x' }).catch((e) => e)) as ActionError
    expect(err.code).toBe('invalid_content')
    expect(err.detail).toBe('slides: no máximo 20')
    expect(await codeOf(setCarouselSlide(deps(), ctxOf(u), { cardId: await card(u, { format: 'reel', slides: [] }), title: 'x' }))).toBe('invalid_format')
    const sched = (await setCarouselSlide(deps(), ctxOf(u), { cardId: await card(u, { publish: 'scheduled' }), title: 'x' }).catch((e) => e)) as ActionError
    expect(sched.code).toBe('conflict')
    expect(sched.detail).toBe('cancele a publicação para editar os slides')
    expect(await codeOf(setCarouselSlide(deps(), ctxOf(v), { cardId: id, title: 'x' }))).toBe('not_found')
    expect(await codeOf(setCarouselSlide(deps(), ctxOf(u), { cardId: id, slideId: 's_aaaaaaaa' }))).toBe('missing_argument')
  })

  it('dois escritores em slides diferentes não perdem nada (Review Focus 3)', async () => {
    const u = await user()
    const id = await card(u)
    await Promise.all([
      setCarouselSlide(deps(), ctxOf(u, 'web'), { cardId: id, slideId: 's_aaaaaaaa', title: 'Da pessoa' }),
      setCarouselSlide(deps(), ctxOf(u), { cardId: id, slideId: 's_bbbbbbbb', title: 'Do Claude' }),
    ])
    expect((await slidesOfCard(id)).slides.map((s) => s.title)).toEqual(['Da pessoa', 'Do Claude'])
  })

  it('avisa do slide na hora, pelo visual efetivo do card', async () => {
    const u = await user()
    const id = await card(u, { slides: [S('s_aaaaaaaa', 'Um'), S('s_bbbbbbbb', 'Dois'), S('s_cccccccc', 'Três')] })
    // No formato único 1200 caracteres cabem na escada de tamanhos: sem corte, só o aviso do método.
    const r = await setCarouselSlide(deps(), ctxOf(u), { cardId: id, slideId: 's_bbbbbbbb', body: 'palavra '.repeat(150).trim() })
    expect(r.fit).toEqual([])
    expect(r.warnings).toEqual([{ slide: 2, code: 'body_over_15_words' }])
  })
})

describe('removeCarouselSlide e setCarouselMeta', () => {
  it('remove, reordena com todos os ids e grava CTA/legenda', async () => {
    const u = await user()
    const id = await card(u, { slides: [S('s_aaaaaaaa', 'A'), S('s_bbbbbbbb', 'B'), S('s_cccccccc', 'C')] })
    expect(await removeCarouselSlide(deps(), ctxOf(u), { cardId: id, slideId: 's_bbbbbbbb' })).toEqual({ total: 2 })
    expect(await codeOf(removeCarouselSlide(deps(), ctxOf(u), { cardId: id, slideId: 's_bbbbbbbb' }))).toBe('not_found')
    expect(await codeOf(setCarouselMeta(deps(), ctxOf(u), { cardId: id, order: ['s_cccccccc'] }))).toBe('invalid_args')
    const r = await setCarouselMeta(deps(), ctxOf(u), { cardId: id, order: ['s_cccccccc', 's_aaaaaaaa'], cta: 'Comenta', caption: 'Legenda' })
    expect(r.slides.map((s) => [s.id, s.position])).toEqual([
      ['s_cccccccc', 1],
      ['s_aaaaaaaa', 2],
    ])
    expect(await slidesOfCard(id)).toMatchObject({ cta: 'Comenta' })
    expect((await activity(id)).map((a) => [a.action, a.slide_id, a.fields])).toEqual([
      ['slide_removed', 's_bbbbbbbb', []],
      ['slide_moved', null, []],
      ['meta_set', null, ['cta', 'caption']],
    ])
  })
})

describe('createCarouselFromCard', () => {
  it('reel do Instagram vira carrossel; texto do LinkedIn vira documento', async () => {
    const u = await user()
    const reel = await card(u, { format: 'reel', slides: [], research: 'pesquisa da origem' })
    const { cardId } = await createCarouselFromCard(deps(), ctxOf(u, 'web'), { sourceCardId: reel })
    const [c] = await adminSql`select platform, format, status, parent_card_id, research, title, content from pipeline_card where id = ${cardId}`
    expect(c).toMatchObject({ platform: 'instagram', format: 'carousel', status: 'script', parent_card_id: reel, research: 'pesquisa da origem', title: 'Meu carrossel' })
    expect((c!.content as { slides: unknown[] }).slides).toEqual([])
    const text = await card(u, { platform: 'linkedin', format: 'text', slides: [] })
    const doc = await createCarouselFromCard(deps(), ctxOf(u, 'web'), { sourceCardId: text })
    const [d] = await adminSql`select format from pipeline_card where id = ${doc.cardId}`
    expect(d!.format).toBe('document')
    expect(await codeOf(createCarouselFromCard(deps(), ctxOf(u, 'web'), { sourceCardId: randomUUID() }))).toBe('not_found')
  })
})

describe('getCarouselKit', () => {
  it('templates, limites e o card com o editor_url', async () => {
    const u = await user()
    const id = await card(u)
    const kit = await getCarouselKit(deps(), ctxOf(u), { cardId: id, webUrl: 'https://app.exemplo' })
    expect(kit.templates.map((t) => t.name)).toEqual(['Clássico', 'Tweet'])
    expect(kit.default_template_id).toBe(SYSTEM_TEMPLATE_IDS.classico)
    expect(kit.fit_hints.tweet).toEqual({ title: 60, body: 400 })
    expect(kit.card).toMatchObject({
      id,
      title: 'Meu carrossel',
      platform: 'instagram',
      template: { id: SYSTEM_TEMPLATE_IDS.classico },
      slides: [
        { id: 's_aaaaaaaa', position: 1 },
        { id: 's_bbbbbbbb', position: 2 },
      ],
      render: null,
      editor_url: `https://app.exemplo/carrosseis/${id}`,
    })
    expect(cardEditorUrl('https://app.exemplo/', id)).toBe(`https://app.exemplo/carrosseis/${id}`)
    const none = await getCarouselKit(deps(), ctxOf(u), { webUrl: 'https://app.exemplo' })
    expect(none.card).toBeUndefined()
  })

  it('card sem id nos slides: o kit grava os ids e o set_carousel_slide acha (Review Focus 1)', async () => {
    const u = await user()
    const id = await card(u, { slides: [{ title: 'Velho', body: '' }] })
    const kit = await getCarouselKit(deps(), ctxOf(u), { cardId: id, webUrl: 'https://app.exemplo' })
    const sid = kit.card!.slides[0]!.id
    expect((await slidesOfCard(id)).slides[0]!.id).toBe(sid)
    const r = await setCarouselSlide(deps(), ctxOf(u), { cardId: id, slideId: sid, title: 'Novo' })
    expect(r.slide.title).toBe('Novo')
  })

  it('setCarouselMeta sem campos só grava os ids que faltavam', async () => {
    const u = await user()
    const id = await card(u, { slides: [{ title: 'Velho', body: '' }] })
    const r = await setCarouselMeta(deps(), ctxOf(u, 'web'), { cardId: id })
    expect((await slidesOfCard(id)).slides[0]!.id).toBe(r.slides[0]!.id)
    expect(await activity(id)).toEqual([])
  })

  it('kit não grava em card com publicação agendada (e não muda o updated_at)', async () => {
    const u = await user()
    const id = await card(u, { slides: [{ title: 'Velho', body: '' }], publish: 'scheduled' })
    const [before] = await adminSql<{ updated_at: Date }[]>`select updated_at from pipeline_card where id = ${id}`
    await getCarouselKit(deps(), ctxOf(u), { cardId: id, webUrl: 'https://app.exemplo' })
    const [after] = await adminSql<{ updated_at: Date; content: { slides: { id?: string }[] } }[]>`select updated_at, content from pipeline_card where id = ${id}`
    expect(after!.content.slides[0]!.id).toBeUndefined()
    expect(after!.updated_at.getTime()).toBe(before!.updated_at.getTime())
  })
})

