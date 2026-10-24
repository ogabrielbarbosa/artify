import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { SYSTEM_TEMPLATE_IDS } from '@repo/render/hash'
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

describe('get_carousel_kit', () => {
  it('com card: manda abrir o editor e traz os slides com id', async () => {
    const u = await user()
    const id = await card(u)
    const res = await call('get_carousel_kit', { card_id: id }, u)
    expect(res.isError).toBeFalsy()
    const url = `http://localhost:3100/carrosseis/${id}`
    expect(res.content[0].text.startsWith(`Peça para a pessoa abrir ${url} para acompanhar ao vivo.`)).toBe(true)
    expect(res.content[0].text).toContain('Clássico')
    expect((res.structuredContent as any).card).toMatchObject({ editor_url: url, slides: [{ id: 's_aaaaaaaa', position: 1 }] })
    expect((res.structuredContent as any).fit_hints.classico).toEqual({ title: 60, body: 280 })
  })

  it('sem card: só os templates', async () => {
    const u = await user()
    const res = await call('get_carousel_kit', {}, u)
    expect(res.isError).toBeFalsy()
    expect((res.structuredContent as any).card).toBeUndefined()
    expect((res.structuredContent as any).templates.map((t: any) => t.name)).toEqual(['Clássico', 'Tweet'])
  })
})

describe('set_carousel_slide e remove_carousel_slide', () => {
  it('cria, reescreve com aviso de corte e remove', async () => {
    const u = await user()
    const id = await card(u)
    const add = await call('set_carousel_slide', { card_id: id, title: 'Dois', body: 'y' }, u)
    expect(add.isError).toBeFalsy()
    const sid = (add.structuredContent as any).slide.id
    expect(add.content[0].text).toBe(`Slide 2 de 2 salvo (id ${sid}).`)
    const long = await call('set_carousel_slide', { card_id: id, slide_id: sid, body: 'palavra '.repeat(150).trim() }, u)
    expect(long.content[0].text).toContain(
      'Aviso: o texto do slide 2 não cabe no template Clássico; encurte e chame de novo com o mesmo slide_id.',
    )
    expect((long.structuredContent as any).fit).toEqual([{ slide: 2, code: 'body_truncated' }])
    const none = await call('set_carousel_slide', { card_id: id, slide_id: sid }, u)
    expect(none.isError).toBe(true)
    expect(none._meta.code).toBe('missing_argument')
    const rm = await call('remove_carousel_slide', { card_id: id, slide_id: sid }, u)
    expect(rm.isError).toBeFalsy()
    expect((rm.structuredContent as any).total).toBe(1)
  })

  it('erros do card: formato e publicação', async () => {
    const u = await user()
    const reel = await call('set_carousel_slide', { card_id: await card(u, 'reel'), title: 'x' }, u)
    expect(reel._meta.code).toBe('invalid_format')
    const sched = await call('set_carousel_slide', { card_id: await card(u, 'carousel', 'scheduled'), title: 'x' }, u)
    expect(sched._meta.code).toBe('conflict')
  })
})

describe('apply_carousel_template', () => {
  it('aplica por apelido; nome de outra company é not_found com as opções (Review Focus 5)', async () => {
    const u = await user()
    const v = await user()
    await adminSql`insert into carousel_template (company_id, name, base, style)
      values (${v.companyId}, 'Só do B', 'classico', ${adminSql.json({ background: 'branco', accent: 'azul', font: 'inter' })})`
    const id = await card(u)
    const ok = await call('apply_carousel_template', { card_id: id, template: 'tweet' }, u)
    expect(ok.isError).toBeFalsy()
    expect((ok.structuredContent as any).template.id).toBe(SYSTEM_TEMPLATE_IDS.tweet)
    const bad = await call('apply_carousel_template', { card_id: id, template: 'Só do B' }, u)
    expect(bad.isError).toBe(true)
    expect(bad._meta.code).toBe('not_found')
    expect(bad._meta.options).toEqual(['Clássico', 'Tweet'])
  })
})

describe('get_pipeline_card e render_carousel', () => {
  it('get_pipeline_card traz o template e o editor_url; render_carousel aceita o nome do template', async () => {
    const u = await user()
    const id = await card(u)
    const res = await call('get_pipeline_card', { card_id: id }, u)
    expect(res.structuredContent).toMatchObject({
      carousel_template: { id: SYSTEM_TEMPLATE_IDS.classico, name: 'Clássico', base: 'classico' },
      editor_url: `http://localhost:3100/carrosseis/${id}`,
    })
    const jobId = randomUUID()
    const jobs = new Proxy({} as never, { get: () => async () => ({ jobId }) })
    const r = await makeCaller(sql, jobs)('render_carousel', { card_id: id, template: 'Tweet' }, u)
    expect(r.isError).toBeFalsy()
    expect(r.structuredContent).toEqual({ job_id: jobId, slide_count: 1, template: 'tweet' })
  })
})
