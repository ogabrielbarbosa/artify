import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { renderHash } from '@repo/render/hash'
import type { JobsPort } from '../../src/index.js'
import { makeCaller, type U } from './helpers.js'

let sql: Sql
let call: ReturnType<typeof makeCaller>
const created: string[] = []
const jobId = randomUUID()
const jobs = new Proxy({} as JobsPort, {
  get: (_t, method: string) => async () => {
    if (method !== 'enqueueRenderCarousel') throw new Error(`não usado: ${method}`)
    return { jobId }
  },
})

beforeAll(() => {
  sql = createSql(databaseUrl)
  call = makeCaller(sql, jobs)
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
const SLIDES = [
  { title: 'Capa', body: 'x' },
  { title: 'Meio', body: 'y' },
  { title: 'Fim', body: 'z' },
]
async function card(u: U) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, content, status, origin)
    values (${u.companyId}, 'Carrossel', 'instagram', 'carousel', ${adminSql.json({ slides: SLIDES, cta: null, caption: null })}, 'script', 'mcp')
    returning id`
  return r!.id
}

describe('render_carousel', () => {
  it('enfileira e responde sem URL de imagem', async () => {
    const u = await user()
    const res = await call('render_carousel', { card_id: await card(u) }, u)
    expect(res.isError).toBeFalsy()
    expect(res.content[0].text).toContain('Gerando 3 imagens (template clássico). Acompanhe com `get_job`')
    expect(res.content[0].text).toContain('a pessoa vê e baixa as imagens no card do app.')
    expect(res.content[0].text).not.toMatch(/https?:\/\//)
    expect(res.structuredContent).toEqual({ job_id: jobId, slide_count: 3, template: 'classico' })
  })

  it('get_pipeline_card mostra o render e os avisos', async () => {
    const u = await user()
    const c = await card(u)
    // O card usa o Tweet do sistema: o render dele está em dia.
    await adminSql`update pipeline_card set carousel_template_id = '00000000-0000-4000-8000-000000000002' where id = ${c}`
    const hash = renderHash({ template: { base: 'tweet', style: { background: 'branco', accent: 'azul', font: 'inter' }, options: {} }, slides: SLIDES, cta: null })
    await adminSql`
      insert into carousel_render (company_id, card_id, template, style, content_hash, slide_count, warnings, origin)
      values (${u.companyId}, ${c}, 'tweet', '{}'::jsonb, ${hash}, 3, ${adminSql.json([{ slide: 3, code: 'body_truncated' }])}, 'web')`
    const res = await call('get_pipeline_card', { card_id: c }, u)
    expect((res.structuredContent as any).render).toMatchObject({ template: 'tweet', slide_count: 3, stale: false })
    expect(res.content[0].text).toContain('slide 3: texto cortado, encurte o texto')
    const none = await call('get_pipeline_card', { card_id: await card(u) }, u)
    expect((none.structuredContent as any).render).toBeNull()
  })
})
