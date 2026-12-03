import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { canvasHash, type CanvasDoc, type ImageEl, type TextEl } from '@repo/render/canvas'
import {
  ActionError,
  applyCanvasOps,
  completeCanvasExport,
  createCanvas,
  deleteCanvasStyle,
  enableCanvas,
  getCanvas,
  listCanvasStyles,
  publishNow,
  startCanvasExport,
  renderCarousel,
  saveCanvasStyle,
  schedulePublication,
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

async function card(u: U, o: { platform?: string; format?: string } = {}) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, content, status, origin)
    values (${u.companyId}, 'Carrossel', ${o.platform ?? 'instagram'}, ${o.format ?? 'carousel'},
      ${adminSql.json({ slides: [], cta: null, caption: null } as never)}, 'script', 'web')
    returning id`
  return r!.id
}
const titleOf = (doc: CanvasDoc, i = 0) => doc.pages[i]!.elements.find((e) => e.kind === 'text' && e.role === 'title') as TextEl

describe('createCanvas', () => {
  it('recusa reel, 9:16 no Instagram e criar duas vezes', async () => {
    const u = await user()
    const reel = await card(u, { format: 'reel' })
    expect(await codeOf(createCanvas(deps(), ctxOf(u), { cardId: reel }))).toBe('not_canvas')
    const c = await card(u)
    expect(await codeOf(createCanvas(deps(), ctxOf(u), { cardId: c, ratio: '9:16' }))).toBe('invalid_canvas')
    const { doc } = await createCanvas(deps(), ctxOf(u), { cardId: c, style: 'twitter', pages: [{ layout: 'cover', fill: { title: 'Oi' } }] })
    expect(titleOf(doc).text).toBe('Oi')
    expect(await codeOf(createCanvas(deps(), ctxOf(u), { cardId: c }))).toBe('already_exists')
    const again = await createCanvas(deps(), ctxOf(u), { cardId: c, style: 'bold', replace: true })
    expect(again.doc.style).toBe('bold')
  })

  it('documento do LinkedIn aceita 9:16', async () => {
    const u = await user()
    const c = await card(u, { platform: 'linkedin', format: 'document' })
    expect((await createCanvas(deps(), ctxOf(u), { cardId: c, ratio: '9:16' })).doc.ratio).toBe('9:16')
  })
})

describe('applyCanvasOps', () => {
  it('grava a atividade canvas_set com a origem', async () => {
    const u = await user()
    const c = await card(u)
    await createCanvas(deps(), ctxOf(u), { cardId: c })
    const r = await applyCanvasOps(deps(), ctxOf(u), { cardId: c, ops: [{ op: 'page.add', layout: 'content', fill: { title: 'Dois' } }] })
    expect(r.doc.pages).toHaveLength(2)
    const acts = await adminSql`select action, origin, origin_detail, slide_id from card_activity where card_id = ${c} order by id`
    expect(acts.at(-1)).toMatchObject({ action: 'canvas_set', origin: 'mcp', origin_detail: 'Claude', slide_id: r.doc.pages[1]!.id })
  })

  it('escritas concorrentes no mesmo elemento ficam as duas', async () => {
    const u = await user()
    const c = await card(u)
    const { doc } = await createCanvas(deps(), ctxOf(u), { cardId: c })
    const t = titleOf(doc)
    const p = doc.pages[0]!.id
    await Promise.all([
      applyCanvasOps(deps(), ctxOf(u, 'web'), { cardId: c, ops: [{ op: 'el.set', page: p, id: t.id, patch: { x: 12 } }] }),
      applyCanvasOps(deps(), ctxOf(u), { cardId: c, ops: [{ op: 'el.set', page: p, id: t.id, patch: { text: 'Do Claude' } }] }),
    ])
    const after = (await getCanvas(deps(), ctxOf(u), c)).doc!
    expect(titleOf(after).x).toBe(12)
    expect(titleOf(after).text).toBe('Do Claude')
    expect(after.rev).toBe(doc.rev + 2)
  })

  it('avisa texto que não cabe, com baseRev diz se houve escrita no meio', async () => {
    const u = await user()
    const c = await card(u)
    const { doc } = await createCanvas(deps(), ctxOf(u), { cardId: c })
    const t = titleOf(doc)
    const r = await applyCanvasOps(deps(), ctxOf(u), {
      cardId: c,
      baseRev: doc.rev,
      ops: [{ op: 'el.set', page: doc.pages[0]!.id, id: t.id, patch: { text: 'palavra '.repeat(80), h: 150, fit: 'fixed' } }],
    })
    expect(r.warnings.map((w) => w.code)).toContain('text_overflow')
    expect(r.concurrent).toBe(false)
    const r2 = await applyCanvasOps(deps(), ctxOf(u), { cardId: c, baseRev: doc.rev, ops: [] })
    expect(r2.concurrent).toBe(true)
  })

  it('outra company não acha o card; op inválida dá invalid_canvas', async () => {
    const u = await user()
    const v = await user()
    const c = await card(u)
    await createCanvas(deps(), ctxOf(u), { cardId: c })
    expect(await codeOf(applyCanvasOps(deps(), ctxOf(v), { cardId: c, ops: [] }))).toBe('not_found')
    expect(await codeOf(applyCanvasOps(deps(), ctxOf(u), { cardId: c, ops: [{ op: 'nada' } as never] }))).toBe('invalid_canvas')
  })

  it('card sem Canva → not_canvas; ferramentas antigas em card Canva → use_canvas', async () => {
    const u = await user()
    const c = await card(u)
    expect(await codeOf(applyCanvasOps(deps(), ctxOf(u), { cardId: c, ops: [] }))).toBe('not_canvas')
    await createCanvas(deps(), ctxOf(u), { cardId: c })
    expect(await codeOf(setCarouselSlide(deps(), ctxOf(u), { cardId: c, title: 'x', body: '' } as never))).toBe('use_canvas')
    expect(await codeOf(renderCarousel(deps(), ctxOf(u), { cardId: c }))).toBe('use_canvas')
  })
})

describe('exportação e publicação', () => {
  it('none → fresh → stale; hash velho recusado; publicar exige imagens atuais', async () => {
    const u = await user()
    const c = await card(u)
    const { doc } = await createCanvas(deps(), ctxOf(u), { cardId: c })
    expect((await getCanvas(deps(), ctxOf(u), c)).export).toBe('none')
    expect(await codeOf(publishNow(deps(), ctxOf(u), c))).toBe('canvas_not_exported')
    expect(await codeOf(schedulePublication(deps(), ctxOf(u), c, { plannedFor: new Date(Date.now() + 86400000).toISOString() }))).toBe('canvas_not_exported')

    expect((await completeCanvasExport(deps(), ctxOf(u, 'web'), { cardId: c, hash: canvasHash(doc), count: 1 })).export).toBe('fresh')
    expect((await getCanvas(deps(), ctxOf(u), c)).export).toBe('fresh')
    expect(await codeOf(publishNow(deps(), ctxOf(u), c))).not.toBe('canvas_not_exported')

    const t = titleOf(doc)
    await applyCanvasOps(deps(), ctxOf(u), { cardId: c, ops: [{ op: 'el.set', page: doc.pages[0]!.id, id: t.id, patch: { x: 1 } }] })
    expect((await getCanvas(deps(), ctxOf(u), c)).export).toBe('stale')
    expect(await codeOf(completeCanvasExport(deps(), ctxOf(u, 'web'), { cardId: c, hash: canvasHash(doc), count: 1 }))).toBe('stale_export')
    expect(await codeOf(publishNow(deps(), ctxOf(u), c))).toBe('canvas_not_exported')
  })
})

describe('estilos e ativação', () => {
  it('salvar estilo esvazia os textos; lista traz sistema e os da company; outra company não apaga', async () => {
    const u = await user()
    const v = await user()
    const c = await card(u)
    await createCanvas(deps(), ctxOf(u), { cardId: c, style: 'editorial', pages: [{ layout: 'cover', fill: { title: 'Segredo' } }] })
    const st = await saveCanvasStyle(deps(), ctxOf(u, 'web'), { name: 'Meu editorial', fromCardId: c })
    const tpl = st.layouts.cover!.elements.find((e) => e.kind === 'text' && e.role === 'title') as TextEl
    expect(tpl.text).toBe('')
    const ids = (await listCanvasStyles(deps(), ctxOf(u))).map((s) => s.id)
    expect(ids).toEqual(expect.arrayContaining(['twitter', 'editorial', 'bold', 'minimal', st.id]))
    expect((await listCanvasStyles(deps(), ctxOf(v))).map((s) => s.id)).not.toContain(st.id)
    expect(await codeOf(deleteCanvasStyle(deps(), ctxOf(v), st.id))).toBe('not_found')
    // o estilo da pessoa serve para criar páginas
    const c2 = await card(u)
    const r = await createCanvas(deps(), ctxOf(u), { cardId: c2, style: st.id })
    expect(r.doc.style).toBe(st.id)
    await deleteCanvasStyle(deps(), ctxOf(u), st.id)
    expect((await listCanvasStyles(deps(), ctxOf(u))).map((s) => s.id)).not.toContain(st.id)
  })

  it('startCanvasExport limpa a exportação: troca de mídia que falha no meio não fica "fresh"', async () => {
    const u = await user()
    const c = await card(u)
    const { doc } = await createCanvas(deps(), ctxOf(u), { cardId: c })
    await completeCanvasExport(deps(), ctxOf(u, 'web'), { cardId: c, hash: canvasHash(doc), count: 1 })
    expect((await getCanvas(deps(), ctxOf(u), c)).export).toBe('fresh')
    await startCanvasExport(deps(), ctxOf(u, 'web'), { cardId: c })
    // a mídia foi trocada, mas a conclusão falhou: o doc continua A e o estado não pode dizer "fresh"
    expect((await getCanvas(deps(), ctxOf(u), c)).export).toBe('none')
    expect(await codeOf(publishNow(deps(), ctxOf(u), c))).toBe('canvas_not_exported')
  })

  it('enableCanvas liga a company também para quem é membro (não dono)', async () => {
    const owner = await user()
    const m = await user()
    await adminSql`insert into company_user (company_id, profile_id, role) values (${owner.companyId}, ${m.userId}, 'member')`
    await enableCanvas(deps(), { ...ctxOf(m, 'web'), companyId: owner.companyId })
    const [co] = await adminSql`select canvas_enabled from company where id = ${owner.companyId}`
    expect(co!.canvas_enabled).toBe(true)
  })

  it('enableCanvas liga a company', async () => {
    const u = await user()
    await enableCanvas(deps(), ctxOf(u, 'web'))
    const [co] = await adminSql`select canvas_enabled from company where id = ${u.companyId}`
    expect(co!.canvas_enabled).toBe(true)
  })
})

describe('image_missing', () => {
  it('capa sem imagem e fundo de cover_photo avisam; content vazio não; com foto some', async () => {
    const u = await user()
    const c = await card(u)
    const { doc, warnings } = await createCanvas(deps(), ctxOf(u), { cardId: c, style: 'impacto', pages: ['cover', 'cover_photo', 'content', 'end'].map((layout) => ({ layout })) })
    const hero = doc.pages[0]!.elements.find((e): e is ImageEl => e.kind === 'image' && e.slot === 'hero')!
    expect(warnings.filter((w) => w.code === 'image_missing')).toEqual([
      { page: 1, element: hero.id, code: 'image_missing' },
      { page: 2, code: 'image_missing' },
    ])
    const [p] = await adminSql<{ id: string }[]>`insert into carousel_photo (company_id, path, width, height, bytes, ready, origin)
      values (${u.companyId}, ${`${u.companyId}/${randomUUID()}.jpg`}, 10, 10, 10, true, 'web') returning id`
    const r = await applyCanvasOps(deps(), ctxOf(u), {
      cardId: c,
      ops: [
        { op: 'el.set', page: doc.pages[0]!.id, id: hero.id, patch: { photo_id: p!.id } },
        { op: 'page.set', id: doc.pages[1]!.id, background: { photo_id: p!.id } },
      ],
    })
    expect(r.warnings.filter((w) => w.code === 'image_missing')).toEqual([])
  })
})
