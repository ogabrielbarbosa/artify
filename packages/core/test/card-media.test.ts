import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import {
  ActionError,
  completeCardMediaUpload,
  createCardMediaUpload,
  deleteCardMedia,
  reorderCardMedia,
  type ActionDeps,
  type CardMediaPort,
  type JobsPort,
  type RequestContext,
} from '../src/index.js'

type U = { userId: string; companyId: string }
let sql: Sql
const created: string[] = []
const noJobs = new Proxy({} as JobsPort, {
  get: () => async () => {
    throw new Error('não enfileira')
  },
})

function fakeMedia() {
  const objects = new Map<string, { bytes: number; mime: string }>()
  const removed: string[] = []
  const port: CardMediaPort = {
    createUploadUrl: async (path) => ({ url: `https://s/${path}`, token: 'tk', expiresAt: new Date() }),
    stat: async (path) => objects.get(path) ?? null,
    remove: async (paths) => void removed.push(...paths),
  }
  return { port, objects, removed }
}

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
async function card(u: U, platform = 'instagram', format = 'reel') {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, origin)
    values (${u.companyId}, 'Card', ${platform}, ${format}, 'web') returning id`
  return r!.id
}
const codeOf = async (p: Promise<unknown>) => ((await p.catch((e) => e)) as ActionError).code
const mp4 = { kind: 'video' as const, mime: 'video/mp4', bytes: 10_000_000, durationSeconds: 30 }

describe('createCardMediaUpload', () => {
  it('sem port → not_configured', async () => {
    const u = await user()
    expect(await codeOf(createCardMediaUpload({ sql, jobs: noJobs }, ctxOf(u), await card(u), mp4))).toBe('not_configured')
  })

  it('reserva pending com o caminho e recusa o segundo vídeo', async () => {
    const u = await user()
    const id = await card(u)
    const m = fakeMedia()
    const deps: ActionDeps = { sql, jobs: noJobs, media: m.port }
    const r = await createCardMediaUpload(deps, ctxOf(u), id, mp4)
    expect(r.media).toMatchObject({ status: 'pending', position: 0, kind: 'video', origin: 'web', createdBy: u.userId })
    expect(r.upload.path).toBe(`${u.companyId}/${id}/${r.media.id}.mp4`)
    expect(r.upload.token).toBe('tk')
    expect(await codeOf(createCardMediaUpload(deps, ctxOf(u), id, mp4))).toBe('invalid_body')
  })

  it('Review Focus 5: pending de 25 h não ocupa vaga; de 1 h ocupa', async () => {
    const u = await user()
    const id = await card(u)
    const deps: ActionDeps = { sql, jobs: noJobs, media: fakeMedia().port }
    const r = await createCardMediaUpload(deps, ctxOf(u), id, mp4)
    await adminSql`update card_media set created_at = now() - interval '1 hour' where id = ${r.media.id}`
    expect(await codeOf(createCardMediaUpload(deps, ctxOf(u), id, mp4))).toBe('invalid_body')
    await adminSql`update card_media set created_at = now() - interval '25 hours' where id = ${r.media.id}`
    const second = await createCardMediaUpload(deps, ctxOf(u), id, mp4)
    expect(second.media.status).toBe('pending')
  })

  it('PNG no reel → invalid_body com o motivo; card alheio → not_found', async () => {
    const u = await user()
    const v = await user()
    const deps: ActionDeps = { sql, jobs: noJobs, media: fakeMedia().port }
    const err = (await createCardMediaUpload(deps, ctxOf(u), await card(u), {
      kind: 'image',
      mime: 'image/png',
      bytes: 10,
    }).catch((e) => e)) as ActionError
    expect(err.code).toBe('invalid_body')
    expect(err.detail).toBe('no Instagram a imagem tem de ser JPEG')
    expect(await codeOf(createCardMediaUpload(deps, ctxOf(u), await card(v), mp4))).toBe('not_found')
  })
})

describe('completeCardMediaUpload', () => {
  it('ausente → not_found; tamanho diferente apaga; certo vira ready', async () => {
    const u = await user()
    const id = await card(u)
    const m = fakeMedia()
    const deps: ActionDeps = { sql, jobs: noJobs, media: m.port }
    const a = await createCardMediaUpload(deps, ctxOf(u), id, mp4)
    expect(await codeOf(completeCardMediaUpload(deps, ctxOf(u), id, a.media.id))).toBe('not_found')
    m.objects.set(a.upload.path, { bytes: 9, mime: 'video/mp4' })
    expect(await codeOf(completeCardMediaUpload(deps, ctxOf(u), id, a.media.id))).toBe('invalid_body')
    expect(m.removed).toContain(a.upload.path)
    expect(await adminSql`select 1 from card_media where id = ${a.media.id}`).toHaveLength(0)

    const b = await createCardMediaUpload(deps, ctxOf(u), id, mp4)
    m.objects.set(b.upload.path, { bytes: mp4.bytes, mime: 'video/mp4' })
    expect((await completeCardMediaUpload(deps, ctxOf(u), id, b.media.id)).status).toBe('ready')
  })
})

describe('reorder e delete', () => {
  it('reordena só com a lista exata; delete apaga e remove', async () => {
    const u = await user()
    const id = await card(u, 'instagram', 'carousel')
    const m = fakeMedia()
    const deps: ActionDeps = { sql, jobs: noJobs, media: m.port }
    const jpg = { kind: 'image' as const, mime: 'image/jpeg', bytes: 100 }
    const one = await createCardMediaUpload(deps, ctxOf(u), id, jpg)
    const two = await createCardMediaUpload(deps, ctxOf(u), id, jpg)
    expect(two.media.position).toBe(1)
    expect(await codeOf(reorderCardMedia(deps, ctxOf(u), id, [one.media.id]))).toBe('invalid_body')
    const rows = await reorderCardMedia(deps, ctxOf(u), id, [two.media.id, one.media.id])
    expect(rows.map((r) => [r.id, r.position])).toEqual([
      [two.media.id, 0],
      [one.media.id, 1],
    ])
    await deleteCardMedia(deps, ctxOf(u), id, one.media.id)
    expect(m.removed).toContain(one.upload.path)
    expect(await adminSql`select 1 from card_media where id = ${one.media.id}`).toHaveLength(0)
    expect(await codeOf(deleteCardMedia(deps, ctxOf(u), id, one.media.id))).toBe('not_found')
  })
})
