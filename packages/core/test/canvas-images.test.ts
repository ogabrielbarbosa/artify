import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import type { CanvasDoc, ImageEl } from '@repo/render/canvas'
import {
  ActionError,
  applyCanvasOps,
  attachCanvasImage,
  clearCanvasImage,
  CANVAS_IMAGE_DAILY_LIMIT,
  createCanvas,
  getCanvas,
  requestCanvasImage,
  type ActionDeps,
  type JobsPort,
  type RequestContext,
} from '../src/index.js'

type U = { userId: string; companyId: string }
let sql: Sql
const created: string[] = []
const calls: Record<string, unknown>[] = []
const jobs = new Proxy({} as JobsPort, {
  get: (_t, name) => async (a: Record<string, unknown>) => {
    if (name === 'enqueueCanvasImage') calls.push(a)
    return { jobId: randomUUID() }
  },
})
const deps = (o: Partial<ActionDeps> = {}): ActionDeps => ({ sql, jobs, imageGeneration: true, ...o })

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

async function card(u: U) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, content, status, origin)
    values (${u.companyId}, 'Carrossel', 'instagram', 'carousel',
      ${adminSql.json({ slides: [], cta: null, caption: null } as never)}, 'script', 'web')
    returning id`
  return r!.id
}
async function impacto(u: U, layouts = ['cover', 'cover_photo', 'content', 'end']) {
  const c = await card(u)
  const { doc, warnings } = await createCanvas(deps(), ctxOf(u), { cardId: c, style: 'impacto', pages: layouts.map((layout) => ({ layout })) })
  return { c, doc, warnings }
}
const hero = (doc: CanvasDoc, i: number) => doc.pages[i]!.elements.find((e): e is ImageEl => e.kind === 'image' && e.slot === 'hero')

describe('requestCanvasImage', () => {
  it('grava brief/cutout/pending no elemento do slot e enfileira com o payload', async () => {
    const u = await user()
    const { c, doc } = await impacto(u)
    const el = hero(doc, 0)!
    calls.length = 0
    const r = await requestCanvasImage(deps(), ctxOf(u), {
      cardId: c,
      pageId: doc.pages[0]!.id,
      source: { url: 'https://example.com/a.png' },
      cutout: true,
      brief: 'O Batman de braços cruzados',
    })
    expect(r.target).toBe('element')
    expect(r.elementId).toBe(el.id)
    const after = (await getCanvas(deps(), ctxOf(u), c)).doc!
    const now = hero(after, 0)!
    expect(now.brief).toBe('O Batman de braços cruzados')
    expect(now.cutout).toBe(true)
    expect(now.pending).toMatch(/^[0-9a-f-]{36}$/)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toEqual({
      companyId: u.companyId,
      cardId: c,
      pageId: doc.pages[0]!.id,
      elementId: el.id,
      target: 'element',
      pending: now.pending,
      mode: 'url',
      url: 'https://example.com/a.png',
      aspect: '1:1', // caixa 900×830
      origin: 'mcp',
      originDetail: 'Claude',
      createdBy: u.userId,
    })
  })

  it('slot que a página não tem cria a imagem na metade de baixo; fundo do cover_photo', async () => {
    const u = await user()
    const { c, doc } = await impacto(u)
    calls.length = 0
    const end = await requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId: doc.pages[3]!.id, source: { prompt: 'uma lâmpada acesa' } })
    expect(end.target).toBe('element')
    const after = (await getCanvas(deps(), ctxOf(u), c)).doc!
    const made = after.pages[3]!.elements.find((e) => e.id === end.elementId) as ImageEl
    expect(made).toMatchObject({ kind: 'image', slot: 'hero', x: 0, y: 675, w: 1080, h: 675 })
    expect(made.pending).toBeTruthy()
    expect(calls[0]).toMatchObject({ mode: 'prompt', prompt: 'uma lâmpada acesa', aspect: '16:9', elementId: end.elementId })
    expect(calls[0]).not.toHaveProperty('url')

    const bg = await requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId: doc.pages[1]!.id, source: { url: 'http://example.com/f.jpg' } })
    expect(bg).toMatchObject({ target: 'background', elementId: null })
    const after2 = (await getCanvas(deps(), ctxOf(u), c)).doc!
    expect(after2.pages[1]!.background.pending).toBeTruthy()
    expect(
      await codeOf(requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId: doc.pages[1]!.id, source: { url: 'http://example.com/f.jpg' }, cutout: true })),
    ).toBe('invalid_args')
    const briefed = await requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId: doc.pages[1]!.id, source: { url: 'http://example.com/f.jpg' }, brief: 'ignorado' })
    expect(briefed.target).toBe('background')
    expect(calls[1]).toMatchObject({ target: 'background', elementId: null, aspect: '3:4', pending: after2.pages[1]!.background.pending })
  })

  it('element_id aponta a imagem; validações; card travado; prompt sem geração', async () => {
    const u = await user()
    const { c, doc } = await impacto(u)
    const pageId = doc.pages[2]!.id
    const el = hero(doc, 2)!
    const r = await requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, elementId: el.id, source: { url: 'https://x.com/i.jpg' } })
    expect(r.elementId).toBe(el.id)
    const text = doc.pages[2]!.elements.find((e) => e.kind === 'text')!
    expect(await codeOf(requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, elementId: text.id, source: { url: 'https://x.com/i.jpg' } }))).toBe('not_found')
    expect(await codeOf(requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId: 'p_zzzzzzzz', source: { url: 'https://x.com/i.jpg' } }))).toBe('not_found')
    expect(await codeOf(requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, source: { url: 'ftp://x.com/i.jpg' } }))).toBe('invalid_url')
    expect(await codeOf(requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, source: { url: `https://x.com/${'a'.repeat(2000)}` } }))).toBe('invalid_url')
    expect(await codeOf(requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, source: { prompt: 'ab' } }))).toBe('invalid_args')
    expect(await codeOf(requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, source: { url: 'https://x.com/i.jpg' }, brief: 'a'.repeat(301) }))).toBe('invalid_args')
    expect(await codeOf(requestCanvasImage(deps({ imageGeneration: false }), ctxOf(u), { cardId: c, pageId, source: { prompt: 'uma lâmpada' } }))).toBe('not_configured')
    await adminSql`update pipeline_card set publish_status = 'scheduled', auto_publish = true, planned_for = now() + interval '1 day' where id = ${c}`
    expect(await codeOf(requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, source: { url: 'https://x.com/i.jpg' } }))).toBe('conflict')
  })

  it(`${CANVAS_IMAGE_DAILY_LIMIT} gerações no dia → quota_exceeded; url segue ok; outra company não acha o card`, async () => {
    const u = await user()
    const { c, doc } = await impacto(u)
    const pageId = doc.pages[2]!.id
    for (let i = 0; i < CANVAS_IMAGE_DAILY_LIMIT - 1; i++) {
      await adminSql`insert into carousel_photo (company_id, path, width, height, bytes, ready, source, origin)
        values (${u.companyId}, ${`${u.companyId}/${randomUUID()}.jpg`}, 10, 10, 10, true, 'generated', 'mcp')`
    }
    // ontem não conta
    await adminSql`insert into carousel_photo (company_id, path, width, height, bytes, ready, source, origin, created_at)
      values (${u.companyId}, ${`${u.companyId}/${randomUUID()}.jpg`}, 10, 10, 10, true, 'generated', 'mcp', now() - interval '2 days')`
    // o job na fila conta
    await adminSql`insert into job (company_id, kind, status, origin) values (${u.companyId}, 'canvas_image', 'queued', 'mcp')`
    const err = (await requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, source: { prompt: 'uma lâmpada' } }).catch((e) => e)) as ActionError
    expect(err.code).toBe('quota_exceeded')
    expect(err.detail).toContain('URL')
    expect((await requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, source: { url: 'https://x.com/i.jpg' } })).target).toBe('element')
    const other = await user()
    expect(await codeOf(requestCanvasImage(deps(), ctxOf(other), { cardId: c, pageId, source: { url: 'https://x.com/i.jpg' } }))).toBe('not_found')
  })
})

describe('attachCanvasImage', () => {
  it('aplica a foto e limpa o pending; pending diferente → superseded e doc intacto; sumiu; travado', async () => {
    const u = await user()
    const { c, doc } = await impacto(u)
    const pageId = doc.pages[0]!.id
    const el = hero(doc, 0)!
    await requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, source: { url: 'https://example.com/a.png' } })
    const pending = hero((await getCanvas(deps(), ctxOf(u), c)).doc!, 0)!.pending!
    const base = { cardId: c, pageId, elementId: el.id, target: 'element' as const, photoId: randomUUID() }

    const rev0 = (await getCanvas(deps(), ctxOf(u), c)).doc!.rev
    expect(await attachCanvasImage(deps(), ctxOf(u), { ...base, pending: randomUUID() })).toBe('superseded')
    const same = (await getCanvas(deps(), ctxOf(u), c)).doc!
    expect(same.rev).toBe(rev0)
    expect(hero(same, 0)!.pending).toBe(pending)

    expect(await attachCanvasImage(deps(), ctxOf(u), { ...base, pending })).toBe('applied')
    const done = hero((await getCanvas(deps(), ctxOf(u), c)).doc!, 0)!
    expect(done.photo_id).toBe(base.photoId)
    expect(done.pending ?? null).toBeNull()

    expect(await attachCanvasImage(deps(), ctxOf(u), { ...base, elementId: 'e_zzzzzzzz', pending })).toBe('element_gone')
    expect(await attachCanvasImage(deps(), ctxOf(u), { ...base, pageId: 'p_zzzzzzzz', pending })).toBe('element_gone')

    const bg = await requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId: doc.pages[1]!.id, source: { url: 'http://example.com/f.jpg' } })
    expect(bg.target).toBe('background')
    const bgPending = (await getCanvas(deps(), ctxOf(u), c)).doc!.pages[1]!.background.pending!
    const bgArgs = { cardId: c, pageId: doc.pages[1]!.id, elementId: null, target: 'background' as const, photoId: randomUUID() }
    expect(await attachCanvasImage(deps(), ctxOf(u), { ...bgArgs, pending: randomUUID() })).toBe('superseded')
    expect(await attachCanvasImage(deps(), ctxOf(u), { ...bgArgs, pending: bgPending })).toBe('applied')
    expect((await getCanvas(deps(), ctxOf(u), c)).doc!.pages[1]!.background.photo_id).toBe(bgArgs.photoId)

    await adminSql`update pipeline_card set publish_status = 'scheduled', auto_publish = true, planned_for = now() + interval '1 day' where id = ${c}`
    expect(await attachCanvasImage(deps(), ctxOf(u), { ...base, pending })).toBe('card_locked')
  })
})

describe('imagem em voo e troca de layout', () => {
  it('troca de layout durante o pedido: liga ao elemento novo do mesmo espaço (pelo pending)', async () => {
    const u = await user()
    const { c, doc } = await impacto(u)
    const pageId = doc.pages[0]!.id
    const el = hero(doc, 0)!
    await requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, source: { url: 'https://example.com/a.png' } })
    const pending = hero((await getCanvas(deps(), ctxOf(u), c)).doc!, 0)!.pending!
    await applyCanvasOps(deps(), ctxOf(u), { cardId: c, ops: [{ op: 'page.set', id: pageId, layout: 'content' }] })
    const rebuilt = hero((await getCanvas(deps(), ctxOf(u), c)).doc!, 0)!
    expect(rebuilt.id).not.toBe(el.id)
    expect(rebuilt.pending).toBe(pending)

    const photoId = randomUUID()
    expect(await attachCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, elementId: el.id, target: 'element', pending, photoId })).toBe('applied')
    const done = hero((await getCanvas(deps(), ctxOf(u), c)).doc!, 0)!
    expect(done).toMatchObject({ id: rebuilt.id, photo_id: photoId, pending: null })
  })

  it('cover → cover_photo durante o pedido: o espaço vira o fundo e a foto cai no fundo', async () => {
    const u = await user()
    const { c, doc } = await impacto(u)
    const pageId = doc.pages[0]!.id
    const el = hero(doc, 0)!
    await requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, source: { url: 'https://example.com/a.png' } })
    const pending = hero((await getCanvas(deps(), ctxOf(u), c)).doc!, 0)!.pending!
    await applyCanvasOps(deps(), ctxOf(u), { cardId: c, ops: [{ op: 'page.set', id: pageId, layout: 'cover_photo' }] })
    expect((await getCanvas(deps(), ctxOf(u), c)).doc!.pages[0]!.background.pending).toBe(pending)

    const photoId = randomUUID()
    expect(await attachCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, elementId: el.id, target: 'element', pending, photoId })).toBe('applied')
    const bg = (await getCanvas(deps(), ctxOf(u), c)).doc!.pages[0]!.background
    expect(bg).toMatchObject({ photo_id: photoId, pending: null })
  })
})

describe('clearCanvasImage', () => {
  it('tira o pending só se ainda for o do pedido; card travado não muda', async () => {
    const u = await user()
    const { c, doc } = await impacto(u)
    const pageId = doc.pages[0]!.id
    await requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, source: { url: 'https://example.com/a.png' } })
    const pending = hero((await getCanvas(deps(), ctxOf(u), c)).doc!, 0)!.pending!

    expect(await clearCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, pending: randomUUID() })).toBe('superseded')
    expect(hero((await getCanvas(deps(), ctxOf(u), c)).doc!, 0)!.pending).toBe(pending)

    expect(await clearCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, pending })).toBe('cleared')
    expect(hero((await getCanvas(deps(), ctxOf(u), c)).doc!, 0)!.pending).toBeNull()

    await requestCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, source: { url: 'https://example.com/b.png' } })
    const p2 = hero((await getCanvas(deps(), ctxOf(u), c)).doc!, 0)!.pending!
    await adminSql`update pipeline_card set publish_status = 'scheduled', auto_publish = true, planned_for = now() + interval '1 day' where id = ${c}`
    expect(await clearCanvasImage(deps(), ctxOf(u), { cardId: c, pageId, pending: p2 })).toBe('card_locked')
  })
})
