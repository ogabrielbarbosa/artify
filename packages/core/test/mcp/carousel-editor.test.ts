import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { TOOLS } from '../../src/mcp/index.js'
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
async function card(u: U, format = 'carousel', publish?: string) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, content, status, origin)
    values (${u.companyId}, 'Carrossel do Claude', 'instagram', ${format},
      ${adminSql.json({ slides: [{ id: 's_aaaaaaaa', title: 'Capa', body: 'x' }], cta: null, caption: null })}, 'script', 'web')
    returning id`
  if (publish) await adminSql`update pipeline_card set publish_status = ${publish}, auto_publish = true, planned_for = now() + interval '1 day' where id = ${r!.id}`
  return r!.id
}
async function photo(u: U) {
  const id = randomUUID()
  await adminSql`insert into carousel_photo (id, company_id, path, width, height, bytes, origin, ready)
    values (${id}, ${u.companyId}, ${`${u.companyId}/${id}.jpg`}, 1080, 1350, 1000, 'web', true)`
  return id
}

describe('tools do formato único', () => {
  it('registro: as novas entram, apply_carousel_template sai', () => {
    const names = TOOLS.map((t) => t.name)
    for (const n of ['get_carousel_kit', 'set_carousel_outline', 'set_carousel_slide', 'remove_carousel_slide', 'reorder_carousel_slides', 'set_carousel_design', 'render_carousel']) {
      expect(names).toContain(n)
    }
    expect(names).not.toContain('apply_carousel_template')
    for (const t of TOOLS.filter((t) => t.name.includes('carousel'))) expect(t.description, t.name).not.toMatch(/template/i)
  })
})

describe('get_carousel_kit', () => {
  it('com card: visual, regras, fotos, slides com id e o editor_url', async () => {
    const u = await user()
    const id = await card(u)
    const ph = await photo(u)
    await adminSql`insert into carousel_look (company_id, design) values (${u.companyId}, ${adminSql.json({ title_font: 'lora', accent: '#FF0000' })})`
    const res = await call('get_carousel_kit', { card_id: id }, u)
    expect(res.isError).toBeFalsy()
    const url = `http://localhost:3100/carrosseis/${id}`
    const text = res.content[0].text
    expect(text.startsWith(`Peça para a pessoa abrir ${url} para acompanhar ao vivo.`)).toBe(true)
    expect(text).toContain('Lora')
    expect(text).toContain('#FF0000')
    expect(text).toContain('[s_aaaaaaaa]')
    expect(text).not.toMatch(/template|Clássico/i)
    const s = res.structuredContent as any
    expect(s.rules).toMatch(/PALAVRA/)
    expect(s.brand_design).toMatchObject({ title_font: 'lora', accent: '#FF0000' })
    expect(s.photos).toEqual([{ id: ph, width: 1080, height: 1350 }])
    expect(s.templates).toBeUndefined()
    expect(s.card).toMatchObject({ editor_url: url, slides: [{ id: 's_aaaaaaaa', position: 1, photo_id: null }], design: { title_font: 'lora' } })
  })

  it('sem card: visual da marca e as regras', async () => {
    const u = await user()
    const res = await call('get_carousel_kit', {}, u)
    expect(res.isError).toBeFalsy()
    const s = res.structuredContent as any
    expect(s.card).toBeUndefined()
    expect(s.fonts.length).toBe(11)
    expect(s.fonts.map((f: { key: string }) => f.key)).toContain('archivo-expanded')
    expect(s.rules.length).toBeGreaterThan(50)
  })
})

describe('set_carousel_outline e reorder_carousel_slides', () => {
  it('plano mantém o id dado, cria os novos e a ordem troca', async () => {
    const u = await user()
    const id = await card(u)
    const res = await call('set_carousel_outline', { card_id: id, slides: [{ slide_id: 's_aaaaaaaa', title: '7 erros' }, { title: 'Erro 1' }] }, u)
    expect(res.isError).toBeFalsy()
    const slides = (res.structuredContent as any).slides
    expect(slides).toHaveLength(2)
    expect(slides[0]).toMatchObject({ id: 's_aaaaaaaa', title: '7 erros', body: 'x' })
    expect(res.content[0].text).toContain('2 slides')
    const order = [slides[1].id, slides[0].id]
    const re = await call('reorder_carousel_slides', { card_id: id, order }, u)
    expect(re.isError).toBeFalsy()
    expect((re.structuredContent as any).slides.map((x: any) => x.id)).toEqual(order)
    const bad = await call('reorder_carousel_slides', { card_id: id, order: [order[0]] }, u)
    expect(bad._meta.code).toBe('invalid_args')
  })
})

describe('set_carousel_slide e remove_carousel_slide', () => {
  it('cria depois de um slide, avisa do método em português e remove', async () => {
    const u = await user()
    const id = await card(u)
    const add = await call('set_carousel_slide', { card_id: id, title: 'Dois', body: 'y' }, u)
    expect(add.isError).toBeFalsy()
    const sid = (add.structuredContent as any).slide.id
    expect(add.content[0].text).toBe(`Slide 2 de 2 salvo (id ${sid}).`)
    const mid = await call('set_carousel_slide', { card_id: id, after_slide_id: 's_aaaaaaaa', title: 'Meio', body: 'palavra '.repeat(20).trim() }, u)
    expect(mid.isError).toBeFalsy()
    expect((mid.structuredContent as any).slide.position).toBe(2)
    expect((mid.structuredContent as any).warnings).toEqual([{ slide: 2, code: 'body_over_15_words' }])
    expect(mid.content[0].text).toContain('Aviso: texto do slide 2 com mais de 15 palavras')
    const cover = await call('set_carousel_slide', { card_id: id, slide_id: 's_aaaaaaaa', title: 'um dois três quatro cinco seis sete oito nove dez onze' }, u)
    expect(cover.isError).toBeFalsy()
    expect(cover.content[0].text).toContain('Aviso: capa com mais de 10 palavras')
    const none = await call('set_carousel_slide', { card_id: id, slide_id: sid }, u)
    expect(none._meta.code).toBe('missing_argument')
    const rm = await call('remove_carousel_slide', { card_id: id, slide_id: sid }, u)
    expect((rm.structuredContent as any).total).toBe(2)
  })

  it('foto: da company entra, de outra é not_found, null tira', async () => {
    const u = await user()
    const v = await user()
    const id = await card(u)
    const mine = await photo(u)
    const theirs = await photo(v)
    const ok = await call('set_carousel_slide', { card_id: id, slide_id: 's_aaaaaaaa', photo_id: mine }, u)
    expect((ok.structuredContent as any).slide.photo_id).toBe(mine)
    const bad = await call('set_carousel_slide', { card_id: id, slide_id: 's_aaaaaaaa', photo_id: theirs }, u)
    expect(bad._meta.code).toBe('not_found')
    const off = await call('set_carousel_slide', { card_id: id, slide_id: 's_aaaaaaaa', photo_id: null }, u)
    expect((off.structuredContent as any).slide.photo_id).toBeNull()
  })

  it('erros do card: formato e publicação', async () => {
    const u = await user()
    const reel = await call('set_carousel_slide', { card_id: await card(u, 'reel'), title: 'x' }, u)
    expect(reel._meta.code).toBe('invalid_format')
    const sched = await call('set_carousel_slide', { card_id: await card(u, 'carousel', 'scheduled'), title: 'x' }, u)
    expect(sched._meta.code).toBe('conflict')
  })
})

describe('set_carousel_design', () => {
  it('card grava só a diferença; valor fora → invalid_args; contraste baixo avisa', async () => {
    const u = await user()
    const id = await card(u)
    const ok = await call('set_carousel_design', { card_id: id, scope: 'card', design: { accent: '#00AA00' } }, u)
    expect(ok.isError).toBeFalsy()
    expect((ok.structuredContent as any).override).toEqual({ accent: '#00AA00' })
    expect((ok.structuredContent as any).effective.accent).toBe('#00AA00')
    const bad = await call('set_carousel_design', { card_id: id, scope: 'card', design: { title_size: 10 } }, u)
    expect(bad.isError).toBe(true)
    expect(bad._meta.code).toBe('invalid_args')
    expect(bad._meta.detail).toContain('design.title_size')
    const low = await call('set_carousel_design', { card_id: id, scope: 'card', design: { text: '#EEEEEE' } }, u)
    expect(low.content[0].text).toContain('Aviso: pouco contraste')
    const brand = await call('set_carousel_design', { card_id: id, scope: 'company', promote: true }, u)
    expect(brand.isError).toBeFalsy()
    expect((brand.structuredContent as any).override).toBeNull()
    expect((brand.structuredContent as any).brand.accent).toBe('#00AA00')
    const noCard = await call('set_carousel_design', { scope: 'card', design: { accent: '#00AA00' } }, u)
    expect(noCard._meta.code).toBe('missing_argument')
  })
})

describe('render_carousel', () => {
  it('sem template na entrada e na saída', async () => {
    const u = await user()
    const id = await card(u)
    const jobId = randomUUID()
    const jobs = new Proxy({} as never, { get: () => async () => ({ jobId }) })
    const r = await makeCaller(sql, jobs)('render_carousel', { card_id: id }, u)
    expect(r.isError).toBeFalsy()
    expect(r.structuredContent).toEqual({ job_id: jobId, slide_count: 1 })
  })
})
