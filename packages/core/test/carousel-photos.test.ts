import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import {
  ActionError,
  completeCarouselPhoto,
  createCarouselPhoto,
  deleteCarouselPhoto,
  listCarouselPhotosTx,
  setCarouselSlide,
  updatePipelineCard,
  type ActionDeps,
  type CardMediaPort,
  type JobsPort,
  type RequestContext,
} from '../src/index.js'

type U = { userId: string; companyId: string }
let sql: Sql
const created: string[] = []
const jobs = new Proxy({} as JobsPort, { get: () => async () => ({ jobId: randomUUID() }) })
const objects = new Map<string, { bytes: number; mime: string }>()
const photos: CardMediaPort = {
  createUploadUrl: async (path) => ({ url: `https://fake/${path}`, token: 't', expiresAt: new Date(Date.now() + 3600_000) }),
  stat: async (path) => objects.get(path) ?? null,
  remove: async (paths) => void paths.forEach((p) => objects.delete(p)),
}
const deps = (): ActionDeps => ({ sql, jobs, photos })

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
  origin: 'web',
  originDetail: null,
})
const codeOf = async (p: Promise<unknown>) => ((await p.catch((e) => e)) as ActionError).code
const rows = (u: U) => adminSql<{ id: string; path: string }[]>`select id, path from carousel_photo where company_id = ${u.companyId}`

describe('fotos do carrossel', () => {
  it('cria com URL e linha; limites; sem porta', async () => {
    const u = await user()
    const r = await createCarouselPhoto(deps(), ctxOf(u), { bytes: 1000, width: 1080, height: 1350 })
    expect(r.path).toBe(`${u.companyId}/${r.photoId}.jpg`)
    expect(r.uploadUrl).toContain(r.path)
    expect((await rows(u)).length).toBe(1)
    expect(await codeOf(createCarouselPhoto(deps(), ctxOf(u), { bytes: 6_000_000, width: 10, height: 10 }))).toBe('invalid_args')
    expect(await codeOf(createCarouselPhoto(deps(), ctxOf(u), { bytes: 10, width: 0, height: 10 }))).toBe('invalid_args')
    expect(await codeOf(createCarouselPhoto({ sql, jobs }, ctxOf(u), { bytes: 10, width: 10, height: 10 }))).toBe('not_configured')
  })

  it('complete confere o objeto', async () => {
    const u = await user()
    const a = await createCarouselPhoto(deps(), ctxOf(u), { bytes: 1000, width: 10, height: 10 })
    expect(await codeOf(completeCarouselPhoto(deps(), ctxOf(u), { photoId: a.photoId }))).toBe('not_found')
    objects.set(a.path, { bytes: 1000, mime: 'image/jpeg' })
    expect(await completeCarouselPhoto(deps(), ctxOf(u), { photoId: a.photoId })).toEqual({ id: a.photoId })
    const b = await createCarouselPhoto(deps(), ctxOf(u), { bytes: 1000, width: 10, height: 10 })
    objects.set(b.path, { bytes: 1000, mime: 'image/png' })
    expect(await codeOf(completeCarouselPhoto(deps(), ctxOf(u), { photoId: b.photoId }))).toBe('invalid_content')
    expect(objects.has(b.path)).toBe(false)
    expect((await rows(u)).map((r) => r.id)).toEqual([a.photoId])
  })

  it('delete apaga linha e objeto; outra company é not_found', async () => {
    const u = await user()
    const o = await user()
    const a = await createCarouselPhoto(deps(), ctxOf(u), { bytes: 1000, width: 10, height: 10 })
    objects.set(a.path, { bytes: 1000, mime: 'image/jpeg' })
    expect(await codeOf(deleteCarouselPhoto(deps(), ctxOf(o), { photoId: a.photoId }))).toBe('not_found')
    await deleteCarouselPhoto(deps(), ctxOf(u), { photoId: a.photoId })
    expect((await rows(u)).length).toBe(0)
    expect(objects.has(a.path)).toBe(false)
  })

  it('foto não concluída não aparece e não vale num slide; concluir lista com os bytes reais', async () => {
    const u = await user()
    const [c] = await adminSql<{ id: string }[]>`
      insert into pipeline_card (company_id, title, platform, format, content, status, origin)
      values (${u.companyId}, 'C', 'instagram', 'carousel', ${adminSql.json({ slides: [{ id: 's_aaaaaaaa', title: 'Um', body: '' }], cta: null, caption: null } as never)}, 'script', 'web')
      returning id`
    const a = await createCarouselPhoto(deps(), ctxOf(u), { bytes: 1000, width: 10, height: 10 })
    const listed = () => withUser(sql, u.userId, (tx) => listCarouselPhotosTx(tx, u.companyId))
    expect(await listed()).toEqual([])
    const set = () => setCarouselSlide(deps(), ctxOf(u), { cardId: c!.id, slideId: 's_aaaaaaaa', photoId: a.photoId })
    expect(await codeOf(set())).toBe('not_found')
    objects.set(a.path, { bytes: 777, mime: 'image/jpeg' })
    await completeCarouselPhoto(deps(), ctxOf(u), { photoId: a.photoId })
    expect((await listed()).map((p) => p.id)).toEqual([a.photoId])
    expect((await adminSql<{ bytes: number }[]>`select bytes from carousel_photo where id = ${a.photoId}`)[0]!.bytes).toBe(777)
    await set()
  })

  it('patch de conteúdo (legenda) preserva o photo_id; photo_id fora de uuid é rejeitado', async () => {
    const u = await user()
    const [c] = await adminSql<{ id: string }[]>`
      insert into pipeline_card (company_id, title, platform, format, content, status, origin)
      values (${u.companyId}, 'C', 'instagram', 'carousel', ${adminSql.json({ slides: [{ id: 's_aaaaaaaa', title: 'Um', body: '' }], cta: null, caption: null } as never)}, 'script', 'web')
      returning id`
    const a = await createCarouselPhoto(deps(), ctxOf(u), { bytes: 1000, width: 10, height: 10 })
    objects.set(a.path, { bytes: 777, mime: 'image/jpeg' })
    await completeCarouselPhoto(deps(), ctxOf(u), { photoId: a.photoId })
    await setCarouselSlide(deps(), ctxOf(u), { cardId: c!.id, slideId: 's_aaaaaaaa', photoId: a.photoId })
    await updatePipelineCard(deps(), ctxOf(u), c!.id, { content: { caption: 'x' } })
    const [row] = await adminSql<{ content: { slides: { photo_id?: string }[]; caption: string } }[]>`select content from pipeline_card where id = ${c!.id}`
    expect(row!.content.caption).toBe('x')
    expect(row!.content.slides[0]!.photo_id).toBe(a.photoId)
    const bad = updatePipelineCard(deps(), ctxOf(u), c!.id, { content: { slides: [{ id: 's_aaaaaaaa', title: 'Um', body: '', photo_id: 'nao-uuid' }] } })
    expect(await codeOf(bad)).toBe('invalid_content')
  })

  it('createUploadUrl que falha não deixa linha', async () => {
    const u = await user()
    const bad: ActionDeps = { sql, jobs, photos: { ...photos, createUploadUrl: async () => { throw new Error('storage fora') } } }
    await expect(createCarouselPhoto(bad, ctxOf(u), { bytes: 10, width: 10, height: 10 })).rejects.toThrow('storage fora')
    expect(await rows(u)).toHaveLength(0)
  })

  it('PNG até 10 MB (.png), JPEG até 5 MB; complete confere o mime gravado', async () => {
    const u = await user()
    const png = await createCarouselPhoto(deps(), ctxOf(u), { bytes: 9_000_000, width: 10, height: 10, mime: 'image/png' })
    expect(png.path).toBe(`${u.companyId}/${png.photoId}.png`)
    expect(await codeOf(createCarouselPhoto(deps(), ctxOf(u), { bytes: 6_000_000, width: 10, height: 10, mime: 'image/jpeg' }))).toBe('invalid_args')
    expect(await codeOf(createCarouselPhoto(deps(), ctxOf(u), { bytes: 11_000_000, width: 10, height: 10, mime: 'image/png' }))).toBe('invalid_args')
    expect(await codeOf(createCarouselPhoto(deps(), ctxOf(u), { bytes: 10, width: 10, height: 10, mime: 'image/gif' as never }))).toBe('invalid_args')
    objects.set(png.path, { bytes: 9_000_000, mime: 'image/png' })
    await completeCarouselPhoto(deps(), ctxOf(u), { photoId: png.photoId })
    const listed = await withUser(sql, u.userId, (tx) => listCarouselPhotosTx(tx, u.companyId))
    expect(listed).toEqual([expect.objectContaining({ id: png.photoId, mime: 'image/png', cutout_of: null })])
    const jpgAsPng = await createCarouselPhoto(deps(), ctxOf(u), { bytes: 10, width: 10, height: 10, mime: 'image/png' })
    objects.set(jpgAsPng.path, { bytes: 10, mime: 'image/jpeg' })
    expect(await codeOf(completeCarouselPhoto(deps(), ctxOf(u), { photoId: jpgAsPng.photoId }))).toBe('invalid_content')
  })

  it('cutoutOf: foto pronta da company vira source cutout; de outra company ou não pronta → not_found', async () => {
    const u = await user()
    const o = await user()
    const orig = await createCarouselPhoto(deps(), ctxOf(u), { bytes: 10, width: 10, height: 10 })
    expect(await codeOf(createCarouselPhoto(deps(), ctxOf(u), { bytes: 10, width: 10, height: 10, mime: 'image/png', cutoutOf: orig.photoId }))).toBe('not_found')
    objects.set(orig.path, { bytes: 10, mime: 'image/jpeg' })
    await completeCarouselPhoto(deps(), ctxOf(u), { photoId: orig.photoId })
    expect(await codeOf(createCarouselPhoto(deps(), ctxOf(o), { bytes: 10, width: 10, height: 10, mime: 'image/png', cutoutOf: orig.photoId }))).toBe('not_found')
    expect(await codeOf(createCarouselPhoto(deps(), ctxOf(u), { bytes: 10, width: 10, height: 10, mime: 'image/png', cutoutOf: 'nao-uuid' }))).toBe('not_found')
    const cut = await createCarouselPhoto(deps(), ctxOf(u), { bytes: 10, width: 10, height: 10, mime: 'image/png', cutoutOf: orig.photoId })
    const [row] = await adminSql<{ source: string; cutout_of: string; mime: string }[]>`select source, cutout_of, mime from carousel_photo where id = ${cut.photoId}`
    expect(row).toEqual({ source: 'cutout', cutout_of: orig.photoId, mime: 'image/png' })
    const [up] = await adminSql<{ source: string }[]>`select source from carousel_photo where id = ${orig.photoId}`
    expect(up!.source).toBe('upload')
  })
})
