import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import {
  ActionError,
  getCarouselKit,
  reorderCarouselSlides,
  setCarouselOutline,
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
const ctxOf = (u: U): RequestContext => ({
  userId: u.userId,
  companyId: u.companyId,
  isPlatformAdmin: false,
  actingAsAdmin: false,
  origin: 'mcp',
  originDetail: 'Claude',
})
const codeOf = async (p: Promise<unknown>) => ((await p.catch((e) => e)) as ActionError).code
const S = (id: string, title: string, body = '') => ({ id, title, body })

async function card(u: U, slides: unknown[] = []) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, content, status, origin)
    values (${u.companyId}, 'Meu carrossel', 'instagram', 'carousel',
      ${adminSql.json({ slides, cta: null, caption: null } as never)}, 'script', 'web')
    returning id`
  return r!.id
}
async function photo(u: U) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into carousel_photo (company_id, path, width, height, bytes, origin, ready)
    values (${u.companyId}, ${`${u.companyId}/${randomUUID()}.jpg`}, 1080, 1350, 1000, 'web', true) returning id`
  return r!.id
}
const contentOf = async (id: string) =>
  (await adminSql<{ content: { slides: { id: string; title: string; body: string; photo_id?: string | null }[] } }[]>`select content from pipeline_card where id = ${id}`)[0]!.content
const activity = (id: string) =>
  adminSql<{ action: string; slide_id: string | null; fields: string[] }[]>`select action, slide_id, fields from card_activity where card_id = ${id} order by id`

describe('setCarouselOutline', () => {
  it('card vazio + 3 títulos cria 3 slides sem texto', async () => {
    const u = await user()
    const id = await card(u)
    const r = await setCarouselOutline(deps(), ctxOf(u), { cardId: id, slides: [{ title: 'a' }, { title: 'b' }, { title: 'c' }] })
    expect(r.slides.map((s) => [s.title, s.body, s.position])).toEqual([['a', '', 1], ['b', '', 2], ['c', '', 3]])
    expect(r.slides[0]!.id).toMatch(/^s_[0-9a-z]{8}$/)
    expect(await activity(id)).toEqual([{ action: 'outline_set', slide_id: null, fields: [] }])
  })

  it('mantém corpo e foto dos que ficam; os outros saem', async () => {
    const u = await user()
    const ph = await photo(u)
    const id = await card(u, [S('s_aaaaaaaa', 'A', 'ba'), S('s_bbbbbbbb', 'B'), { ...S('s_cccccccc', 'C', 'bc'), photo_id: ph }])
    const r = await setCarouselOutline(deps(), ctxOf(u), { cardId: id, slides: [{ slideId: 's_cccccccc', title: 'c2' }, { title: 'novo' }] })
    expect(r.slides.map((s) => [s.id, s.title, s.body, s.photo_id])).toEqual([
      ['s_cccccccc', 'c2', 'bc', ph],
      [r.slides[1]!.id, 'novo', '', null],
    ])
    expect((await contentOf(id)).slides).toHaveLength(2)
  })

  it('valida limite, slideId desconhecido e repetido', async () => {
    const u = await user()
    const id = await card(u, [S('s_aaaaaaaa', 'A')])
    const many = Array.from({ length: 21 }, (_, i) => ({ title: `t${i}` }))
    expect(await codeOf(setCarouselOutline(deps(), ctxOf(u), { cardId: id, slides: many }))).toBe('invalid_content')
    expect(await codeOf(setCarouselOutline(deps(), ctxOf(u), { cardId: id, slides: [] }))).toBe('invalid_content')
    expect(await codeOf(setCarouselOutline(deps(), ctxOf(u), { cardId: id, slides: [{ slideId: 's_zzzzzzzz', title: 'x' }] }))).toBe('not_found')
    expect(await codeOf(setCarouselOutline(deps(), ctxOf(u), { cardId: id, slides: [{ slideId: 's_aaaaaaaa', title: 'x' }, { slideId: 's_aaaaaaaa', title: 'y' }] }))).toBe('invalid_args')
  })
})

describe('setCarouselSlide: afterSlideId e foto', () => {
  it('cria logo depois de um slide; com position é invalid_args', async () => {
    const u = await user()
    const id = await card(u, [S('s_aaaaaaaa', 'A'), S('s_bbbbbbbb', 'B')])
    const r = await setCarouselSlide(deps(), ctxOf(u), { cardId: id, afterSlideId: 's_aaaaaaaa', title: 'x' })
    expect(r.slide.position).toBe(2)
    expect((await contentOf(id)).slides.map((s) => s.title)).toEqual(['A', 'x', 'B'])
    expect(await codeOf(setCarouselSlide(deps(), ctxOf(u), { cardId: id, afterSlideId: 's_aaaaaaaa', position: 1, title: 'y' }))).toBe('invalid_args')
    expect(await codeOf(setCarouselSlide(deps(), ctxOf(u), { cardId: id, afterSlideId: 's_zzzzzzzz', title: 'y' }))).toBe('not_found')
  })

  it('foto de outra company é not_found; a própria grava e loga photo_set', async () => {
    const u = await user()
    const other = await user()
    const id = await card(u, [S('s_aaaaaaaa', 'A'), S('s_bbbbbbbb', 'B')])
    const foreign = await photo(other)
    expect(await codeOf(setCarouselSlide(deps(), ctxOf(u), { cardId: id, slideId: 's_aaaaaaaa', photoId: foreign }))).toBe('not_found')
    const mine = await photo(u)
    const r = await setCarouselSlide(deps(), ctxOf(u), { cardId: id, slideId: 's_aaaaaaaa', photoId: mine })
    expect(r.slide.photo_id).toBe(mine)
    expect((await contentOf(id)).slides[0]!.photo_id).toBe(mine)
    expect(await activity(id)).toEqual([{ action: 'photo_set', slide_id: 's_aaaaaaaa', fields: ['photo_id'] }])
    // editar o texto do outro slide não perde a foto deste; null tira
    await setCarouselSlide(deps(), ctxOf(u), { cardId: id, slideId: 's_bbbbbbbb', title: 'B2' })
    expect((await contentOf(id)).slides[0]!.photo_id).toBe(mine)
    await setCarouselSlide(deps(), ctxOf(u), { cardId: id, slideId: 's_aaaaaaaa', photoId: null, title: 'A2' })
    const last = (await activity(id)).at(-1)!
    expect(last).toMatchObject({ action: 'slide_set', fields: ['title', 'photo_id'] })
    expect((await contentOf(id)).slides[0]!.photo_id).toBeNull()
  })

  it('avisos do método: 9º slide e capa longa', async () => {
    const u = await user()
    const slides = Array.from({ length: 8 }, (_, i) => S(`s_aaaaaaa${i}`, `t${i}`, 'curto'))
    const id = await card(u, slides)
    const r = await setCarouselSlide(deps(), ctxOf(u), { cardId: id, title: 'nove', body: 'x' })
    expect(r.warnings.map((w) => w.code)).toContain('over_8_slides')
    const cover = await setCarouselSlide(deps(), ctxOf(u), { cardId: id, slideId: 's_aaaaaaa0', title: 'um dois três quatro cinco seis sete oito nove dez onze' })
    expect(cover.warnings.map((w) => w.code)).toContain('cover_over_10_words')
    expect(cover.warnings.filter((w) => w.code.endsWith('_truncated'))).toEqual([])
  })
})

describe('reorderCarouselSlides', () => {
  it('reordena e rejeita ids faltando', async () => {
    const u = await user()
    const id = await card(u, [S('s_aaaaaaaa', 'A'), S('s_bbbbbbbb', 'B')])
    expect(await codeOf(reorderCarouselSlides(deps(), ctxOf(u), { cardId: id, order: ['s_aaaaaaaa'] }))).toBe('invalid_args')
    const r = await reorderCarouselSlides(deps(), ctxOf(u), { cardId: id, order: ['s_bbbbbbbb', 's_aaaaaaaa'] })
    expect(r.slides.map((s) => s.id)).toEqual(['s_bbbbbbbb', 's_aaaaaaaa'])
    expect((await activity(id)).at(-1)!.action).toBe('slide_moved')
  })
})

describe('getCarouselKit', () => {
  it('traz design efetivo, fotos, regras e render nulo', async () => {
    const u = await user()
    const ph = await photo(u)
    const id = await card(u, [S('s_aaaaaaaa', 'A')])
    const kit = await getCarouselKit(deps(), ctxOf(u), { cardId: id, webUrl: 'https://web.test' })
    expect(kit.photos.map((p) => p.id)).toEqual([ph])
    expect(kit.rules.length).toBeGreaterThan(0)
    expect(kit.card).toMatchObject({ id, render: null, design_override: null, editor_url: `https://web.test/carrosseis/${id}` })
    expect(kit.card!.design).toEqual(kit.brand_design)
    expect(kit.card!.fit_hints.title).toBeGreaterThan(0)
    expect(kit.fonts.length).toBeGreaterThan(0)
  })
})
