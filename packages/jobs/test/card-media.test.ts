import { afterAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { cardMediaPath, createCardMediaStore, storeCardMedia } from '../src/card-media.js'
import { cleanupCardActivity, cleanupCardMedia } from '../src/handlers/card-media-cleanup.js'
import { endTestSql, fakeCardMediaStore, testSql } from './fakes.js'
import { created, newCompany } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

type Rec = { method: string; url: string; headers: Headers; body: string | null }
function fakeFetch(reply: (r: Rec) => Response) {
  const calls: Rec[] = []
  const fn = (async (url: string, init: RequestInit = {}) => {
    const r: Rec = {
      method: init.method ?? 'GET',
      url: String(url),
      headers: new Headers(init.headers),
      body: typeof init.body === 'string' ? init.body : null,
    }
    calls.push(r)
    return reply(r)
  }) as typeof fetch
  return { fn, calls }
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } })

describe('cardMediaPath', () => {
  it('extensão pelo tipo', () => {
    expect(cardMediaPath('c', 'k', 'm', 'video/quicktime')).toBe('c/k/m.mov')
    expect(cardMediaPath('c', 'k', 'm', 'video/mp4')).toBe('c/k/m.mp4')
    expect(cardMediaPath('c', 'k', 'm', 'image/jpeg')).toBe('c/k/m.jpg')
    expect(cardMediaPath('c', 'k', 'm', 'image/png')).toBe('c/k/m.png')
    expect(cardMediaPath('c', 'k', 'm', 'application/pdf')).toBe('c/k/m.pdf')
  })
})

describe('createCardMediaStore', () => {
  const opts = { supabaseUrl: 'http://sb.test/', serviceRoleKey: 'service-key-xyz' }

  it('createUploadUrl e createDownloadUrl', async () => {
    const f = fakeFetch((r) =>
      r.url.includes('/upload/sign/')
        ? json({ url: '/object/upload/sign/card-media/a/b.jpg?token=TK', token: 'TK' })
        : json({ signedURL: '/object/sign/card-media/a/b.jpg?token=DL' }),
    )
    const s = createCardMediaStore({ ...opts, fetch: f.fn })
    const up = await s.createUploadUrl('a/b.jpg')
    expect(f.calls[0]).toMatchObject({ method: 'POST', url: 'http://sb.test/storage/v1/object/upload/sign/card-media/a/b.jpg' })
    expect(f.calls[0]!.headers.get('authorization')).toBe('Bearer service-key-xyz')
    expect(up.url).toBe('http://sb.test/storage/v1/object/upload/sign/card-media/a/b.jpg?token=TK')
    expect(up.token).toBe('TK')
    expect(await s.createDownloadUrl('a/b.jpg', 3600)).toBe('http://sb.test/storage/v1/object/sign/card-media/a/b.jpg?token=DL')
    expect(JSON.parse(f.calls[1]!.body!)).toEqual({ expiresIn: 3600 })
  })

  it('stat lê size e content_type; ausente → null', async () => {
    const f = fakeFetch((r) =>
      r.url.endsWith('/x.jpg') ? json({ size: 5, content_type: 'image/jpeg' }) : json({ error: 'not_found' }, 400),
    )
    const s = createCardMediaStore({ ...opts, fetch: f.fn })
    expect(await s.stat('a/x.jpg')).toEqual({ bytes: 5, mime: 'image/jpeg' })
    expect(f.calls[0]!.url).toBe('http://sb.test/storage/v1/object/info/card-media/a/x.jpg')
    expect(await s.stat('a/y.jpg')).toBeNull()
  })

  it('open com range, put e remove', async () => {
    const f = fakeFetch((r) => (r.method === 'GET' ? new Response('el') : json({})))
    const s = createCardMediaStore({ ...opts, fetch: f.fn })
    const body = await new Response(await s.open('a/x.mp4', { start: 1, end: 2 })).text()
    expect(body).toBe('el')
    expect(f.calls[0]!.url).toBe('http://sb.test/storage/v1/object/authenticated/card-media/a/x.mp4')
    expect(f.calls[0]!.headers.get('range')).toBe('bytes=1-2')
    await s.put('a/x.jpg', new Uint8Array([1]), 'image/jpeg')
    expect(f.calls[1]!.headers.get('x-upsert')).toBe('true')
    await s.remove(['a/x.jpg', 'a/y.jpg'])
    expect(f.calls[2]).toMatchObject({ method: 'DELETE', url: 'http://sb.test/storage/v1/object/card-media' })
    expect(JSON.parse(f.calls[2]!.body!)).toEqual({ prefixes: ['a/x.jpg', 'a/y.jpg'] })
  })

  it('erro HTTP lança sem a service key', async () => {
    const f = fakeFetch(() => new Response('boom', { status: 500 }))
    const err = await createCardMediaStore({ ...opts, fetch: f.fn })
      .createUploadUrl('a')
      .catch((e) => e)
    expect(err.message).toContain('HTTP 500')
    expect(err.message).not.toContain('service-key-xyz')
  })
})

async function card(companyId: string) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, origin) values (${companyId}, 'Card', 'web') returning id`
  return r!.id
}

describe('storeCardMedia e cleanupCardMedia', () => {
  it('storeCardMedia sobe e grava ready com origem automation', async () => {
    const u = await newCompany()
    const cardId = await card(u.companyId)
    const store = fakeCardMediaStore()
    const r = await storeCardMedia(
      { sql: testSql(), cardMedia: store },
      {
        companyId: u.companyId,
        cardId,
        kind: 'image',
        mime: 'image/jpeg',
        bytes: new Uint8Array([1, 2, 3]),
        position: 0,
        width: 1080,
        height: 1350,
        origin: 'automation',
        originDetail: 'render_carousel',
        createdBy: null,
      },
    )
    expect(r.path).toBe(`${u.companyId}/${cardId}/${r.mediaId}.jpg`)
    expect(store.objects.has(r.path)).toBe(true)
    const [row] = await adminSql`select status, bytes, origin, width from card_media where id = ${r.mediaId}`
    expect(row).toMatchObject({ status: 'ready', origin: 'automation', width: 1080 })
    expect(Number(row!.bytes)).toBe(3)
  })

  it('cleanup apaga a lixeira e os pending com mais de 24 h', async () => {
    const u = await newCompany()
    const cardId = await card(u.companyId)
    const store = fakeCardMediaStore()
    const paths: string[] = []
    for (const hours of [25, 1]) {
      const [m] = await adminSql<{ path: string }[]>`
        insert into card_media (company_id, card_id, kind, path, mime, bytes, origin, created_at)
        values (${u.companyId}, ${cardId}, 'image', ${`${u.companyId}/${cardId}/${hours}h.jpg`}, 'image/jpeg', 1, 'web',
          now() - make_interval(hours => ${hours}))
        returning path`
      paths.push(m!.path)
      await store.put(m!.path, new Uint8Array([1]), 'image/jpeg')
    }
    const trashed = `${u.companyId}/${cardId}/old.jpg`
    await adminSql`insert into card_media_trash (path, purge_after) values (${trashed}, now() - interval '1 minute')`
    await store.put(trashed, new Uint8Array([1]), 'image/jpeg')

    const first = await cleanupCardMedia({ sql: testSql(), cardMedia: store, now: () => new Date() }, { companyIds: [u.companyId] })
    expect(first).toEqual({ removed: 1, stalePending: 1 })
    expect(store.objects.has(trashed)).toBe(false)
    expect(await adminSql`select 1 from card_media where path = ${paths[0]!}`).toHaveLength(0)
    expect(await adminSql`select 1 from card_media where path = ${paths[1]!}`).toHaveLength(1)
    // O pending abandonado foi para a lixeira: sai depois que a URL de upload dele vence (2 h).
    const early = await cleanupCardMedia({ sql: testSql(), cardMedia: store, now: () => new Date() }, { companyIds: [u.companyId] })
    expect(early.removed).toBe(0)
    await adminSql`update card_media_trash set purge_after = now() - interval '1 minute' where path like ${`${u.companyId}/%`}`
    const second = await cleanupCardMedia({ sql: testSql(), cardMedia: store, now: () => new Date() }, { companyIds: [u.companyId] })
    expect(second.removed).toBe(1)
    expect(store.objects.has(paths[0]!)).toBe(false)
    expect(await adminSql`select 1 from card_media_trash where path like ${`${u.companyId}/%`}`).toHaveLength(0)
  })

  it('upload recusado e reenviado depois pela URL assinada ainda é apagado', async () => {
    const u = await newCompany()
    const cardId = await card(u.companyId)
    const store = fakeCardMediaStore()
    const path = `${u.companyId}/${cardId}/recusado.jpg`
    await adminSql`
      insert into card_media (company_id, card_id, kind, path, mime, bytes, origin)
      values (${u.companyId}, ${cardId}, 'image', ${path}, 'image/jpeg', 10, 'web')`
    // O complete recusou: a linha sai (e o objeto, na hora).
    await adminSql`delete from card_media where path = ${path}`
    const [t] = await adminSql`select purge_after > now() + interval '1 hour' as later from card_media_trash where path = ${path}`
    expect(t!.later).toBe(true)
    // O navegador reenviou pela URL ainda válida.
    await store.put(path, new Uint8Array([1]), 'image/jpeg')
    await adminSql`update card_media_trash set purge_after = now() - interval '1 minute' where path = ${path}`
    await cleanupCardMedia({ sql: testSql(), cardMedia: store, now: () => new Date() }, { companyIds: [u.companyId] })
    expect(store.objects.has(path)).toBe(false)
  })

  it('cleanupCardActivity apaga a atividade com mais de 30 dias (H)', async () => {
    const u = await newCompany()
    const cardId = await card(u.companyId)
    await adminSql`insert into card_activity (company_id, card_id, action, origin, created_at) values
      (${u.companyId}, ${cardId}, 'slide_set', 'mcp', now() - interval '31 days'),
      (${u.companyId}, ${cardId}, 'slide_set', 'mcp', now() - interval '29 days')`
    expect(await cleanupCardActivity({ sql: testSql(), now: () => new Date() }, { companyIds: [u.companyId] })).toBe(1)
    expect(await adminSql`select 1 from card_activity where card_id = ${cardId}`).toHaveLength(1)
  })
})
