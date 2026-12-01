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
async function card(u: U) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, content, status, origin)
    values (${u.companyId}, 'Carrossel', 'instagram', 'carousel', ${adminSql.json({ slides: [], cta: null, caption: null })}, 'script', 'web')
    returning id`
  return r!.id
}

describe('tools do Canva', () => {
  it('registro', () => {
    const names = TOOLS.map((t) => t.name)
    for (const n of ['get_canvas_kit', 'create_canvas', 'set_canvas_page', 'edit_canvas', 'remove_canvas_page', 'reorder_canvas_pages']) expect(names).toContain(n)
  })

  it('kit sem card: estilos com layouts, papéis e capacidade', async () => {
    const u = await user()
    const res = await call('get_canvas_kit', {}, u)
    expect(res.isError).toBeFalsy()
    const styles = res.structuredContent.styles as { id: string; layouts: { name: string; roles: Record<string, number> }[] }[]
    expect(styles.map((s) => s.id)).toEqual(expect.arrayContaining(['twitter', 'editorial', 'bold', 'minimal']))
    expect(styles[0]!.layouts.find((l) => l.name === 'content')!.roles.title).toBeGreaterThan(10)
  })

  it('cria, escreve página por página ao vivo, reordena e tira', async () => {
    const u = await user()
    const id = await card(u)
    const c = await call('create_canvas', { card_id: id, style: 'editorial' }, u)
    expect(c.isError).toBeFalsy()
    const p2 = await call('set_canvas_page', { card_id: id, layout: 'content', texts: { title: 'Passo 1', body: 'Faça **isso**' } }, u)
    expect(p2.isError).toBeFalsy()
    const pageId = p2.structuredContent.page_id as string
    const acts = await adminSql`select action, origin_detail, slide_id from card_activity where card_id = ${id} order by id`
    expect(acts.at(-1)).toMatchObject({ action: 'canvas_set', origin_detail: 'Claude', slide_id: pageId })
    const again = await call('set_canvas_page', { card_id: id, page_id: pageId, layout: 'content', texts: { title: 'Passo 1 (novo)' } }, u)
    expect(again.content[0].text).toMatch(/Página 2 de 2/)
    const kit = await call('get_canvas_kit', { card_id: id }, u)
    const pages = (kit.structuredContent.card as { pages: { id: string; texts: Record<string, string> }[] }).pages
    expect(pages[1]!.texts.title).toBe('Passo 1 (novo)')
    expect((await call('reorder_canvas_pages', { card_id: id, page_ids: [pageId, pages[0]!.id] }, u)).isError).toBeFalsy()
    expect((await call('remove_canvas_page', { card_id: id, page_id: pageId }, u)).isError).toBeFalsy()
  })

  it('ferramenta antiga em card do Canva → [use_canvas]; workspace diz canvas_enabled', async () => {
    const u = await user()
    const id = await card(u)
    await call('create_canvas', { card_id: id }, u)
    const old = await call('set_carousel_slide', { card_id: id, title: 'x' }, u)
    expect(old.isError).toBe(true)
    expect(old.content[0].text).toMatch(/^\[use_canvas\]/)
    await adminSql`update company set canvas_enabled = true where id = ${u.companyId}`
    const ws = await call('get_workspace', {}, u)
    expect(ws.structuredContent.canvas_enabled).toBe(true)
  })

  it('get_pipeline_card diz o estado das imagens do Canva', async () => {
    const u = await user()
    const id = await card(u)
    const plain = await call('get_pipeline_card', { card_id: id }, u)
    expect(plain.structuredContent.canvas).toBeNull()
    await call('create_canvas', { card_id: id }, u)
    const res = await call('get_pipeline_card', { card_id: id }, u)
    expect(res.structuredContent.canvas).toEqual({ pages: 1, export: 'none' })
    expect(res.content[0].text).toMatch(/Canva/)
  })

  it('el.add malformado → [invalid_canvas], não erro interno', async () => {
    const u = await user()
    const id = await card(u)
    await call('create_canvas', { card_id: id }, u)
    const kit = await call('get_canvas_kit', { card_id: id }, u)
    const page = (kit.structuredContent.card as { pages: { id: string }[] }).pages[0]!.id
    const res = await call('edit_canvas', { card_id: id, ops: [{ op: 'el.add', page }] }, u)
    expect(res.content[0].text).toMatch(/^\[invalid_canvas\]/)
  })

  it('edit_canvas com op inválida → [invalid_canvas]', async () => {
    const u = await user()
    const id = await card(u)
    await call('create_canvas', { card_id: id }, u)
    const res = await call('edit_canvas', { card_id: id, ops: [{ op: 'doc.set', ratio: '9:16' }] }, u)
    expect(res.content[0].text).toMatch(/^\[invalid_canvas\]/)
  })
})
