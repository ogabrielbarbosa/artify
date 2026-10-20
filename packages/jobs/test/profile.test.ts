import { randomUUID } from 'node:crypto'
import { asc, eq } from 'drizzle-orm'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { schema } from '@repo/db'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import type { Profile } from '@repo/integrations'
import { AVATAR_BUCKET, AVATAR_MAX_BYTES, AVATAR_TIMEOUT_MS, createAvatarStore } from '../src/avatars.js'
import { refreshProfile } from '../src/handlers/profile.js'
import { endTestSql, FIXED_NOW, fakeAvatars, fakeDeps, fakeInstagram, fixtureProfile } from './fakes.js'
import { created, db, getAccount, insertAccount, newCompany } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

const SOURCE_ID = 'synthetic_ogabarbosa'

function profile(over: Partial<Profile> = {}): Profile {
  return {
    ...fixtureProfile(),
    bio: 'Primeira linha\nsegunda linha',
    externalUrl: 'https://exemplo.com',
    isVerified: true,
    isBusiness: true,
    category: 'Creator',
    displayName: 'Gabriel Barbosa',
    avatarUrl: `https://scontent.cdninstagram.com/v/t51.2885-19/${SOURCE_ID}.jpg?sig=1`,
    avatarSourceId: SOURCE_ID,
    ...over,
  }
}

async function scenario(status: 'active' | 'not_found' | 'paused' = 'active') {
  const u = await newCompany()
  const accountId = await insertAccount(u, { status })
  return { ...u, accountId }
}

const snapshotsOfAccount = (accountId: string) =>
  db()
    .select()
    .from(schema.accountSnapshot)
    .where(eq(schema.accountSnapshot.accountId, accountId))
    .orderBy(asc(schema.accountSnapshot.capturedAt))

describe('refreshProfile', () => {
  it('grava snapshot completo e atualiza a conta', async () => {
    const s = await scenario()
    const p = profile()
    const deps = fakeDeps({ instagram: fakeInstagram({ profile: p }) })

    const r = await refreshProfile(deps, { companyId: s.companyId, accountId: s.accountId })
    expect(r).toBe('ok')

    const avatarPath = `${s.companyId}/${s.accountId}/${SOURCE_ID}.jpg`
    expect(deps.avatars.downloads).toEqual([p.avatarUrl])
    expect(deps.avatars.puts).toEqual([{ path: avatarPath, contentType: 'image/jpeg' }])

    const snaps = await snapshotsOfAccount(s.accountId)
    expect(snaps).toHaveLength(1)
    expect(snaps[0]).toMatchObject({
      companyId: s.companyId,
      capturedAt: FIXED_NOW,
      followers: p.followers,
      following: p.following,
      postCount: p.postCount,
      displayName: 'Gabriel Barbosa',
      bio: 'Primeira linha\nsegunda linha',
      externalUrl: 'https://exemplo.com',
      isVerified: true,
      isBusiness: true,
      category: 'Creator',
      avatarPath,
    })

    expect(await getAccount(s.accountId)).toMatchObject({
      externalId: p.externalId,
      displayName: 'Gabriel Barbosa',
      bio: 'Primeira linha\nsegunda linha',
      externalUrl: 'https://exemplo.com',
      isVerified: true,
      isBusiness: true,
      category: 'Creator',
      avatarPath,
      avatarSourceId: SOURCE_ID,
      lastSyncedAt: FIXED_NOW,
      status: 'active',
    })
  })

  it('não baixa a foto de novo quando o id não muda', async () => {
    const s = await scenario()
    const avatars = fakeAvatars()
    // Mesma foto, assinatura da URL renovada.
    const first = fakeDeps({ avatars, instagram: fakeInstagram({ profile: profile() }) })
    await refreshProfile(first, { companyId: s.companyId, accountId: s.accountId })
    const later = new Date(FIXED_NOW.getTime() + 86_400_000)
    const second = fakeDeps({
      avatars,
      now: () => later,
      instagram: fakeInstagram({
        profile: profile({ avatarUrl: `https://scontent.cdninstagram.com/v/t51.2885-19/${SOURCE_ID}.jpg?sig=2` }),
      }),
    })
    await refreshProfile(second, { companyId: s.companyId, accountId: s.accountId })

    expect(avatars.downloads).toHaveLength(1)
    const snaps = await snapshotsOfAccount(s.accountId)
    expect(snaps).toHaveLength(2)
    expect(snaps[1]!.avatarPath).toBe(snaps[0]!.avatarPath)
    expect(snaps[1]!.avatarPath).toBe(`${s.companyId}/${s.accountId}/${SOURCE_ID}.jpg`)
    expect((await getAccount(s.accountId)).lastSyncedAt).toEqual(later)
  })

  it('foto nova quando o id muda', async () => {
    const s = await scenario()
    const avatars = fakeAvatars()
    await refreshProfile(fakeDeps({ avatars, instagram: fakeInstagram({ profile: profile() }) }), {
      companyId: s.companyId,
      accountId: s.accountId,
    })
    const later = new Date(FIXED_NOW.getTime() + 86_400_000)
    await refreshProfile(
      fakeDeps({
        avatars,
        now: () => later,
        instagram: fakeInstagram({
          profile: profile({
            avatarUrl: 'https://scontent.cdninstagram.com/v/t51.2885-19/foto_nova.jpg',
            avatarSourceId: 'foto_nova',
          }),
        }),
      }),
      { companyId: s.companyId, accountId: s.accountId },
    )

    const oldPath = `${s.companyId}/${s.accountId}/${SOURCE_ID}.jpg`
    const newPath = `${s.companyId}/${s.accountId}/foto_nova.jpg`
    expect(avatars.puts.map((p) => p.path)).toEqual([oldPath, newPath])
    const snaps = await snapshotsOfAccount(s.accountId)
    expect(snaps.map((x) => x.avatarPath)).toEqual([oldPath, newPath])
    expect(await getAccount(s.accountId)).toMatchObject({ avatarPath: newPath, avatarSourceId: 'foto_nova' })
  })

  it('falha no download mantém a foto anterior e não lança', async () => {
    const s = await scenario()
    const oldPath = `${s.companyId}/${s.accountId}/antiga.jpg`
    await db()
      .update(schema.account)
      .set({ avatarPath: oldPath, avatarSourceId: 'antiga' })
      .where(eq(schema.account.id, s.accountId))
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const deps = fakeDeps({ avatars: fakeAvatars({ failDownload: true }), instagram: fakeInstagram({ profile: profile() }) })

    const r = await refreshProfile(deps, { companyId: s.companyId, accountId: s.accountId })
    expect(r).toBe('ok')
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()

    expect(deps.avatars.downloads).toHaveLength(1)
    expect(deps.avatars.puts).toHaveLength(0)
    const snaps = await snapshotsOfAccount(s.accountId)
    expect(snaps).toHaveLength(1)
    expect(snaps[0]!.avatarPath).toBe(oldPath)
    expect(await getAccount(s.accountId)).toMatchObject({
      avatarPath: oldPath,
      avatarSourceId: 'antiga',
      bio: 'Primeira linha\nsegunda linha',
      lastSyncedAt: FIXED_NOW,
    })
  })

  it('perfil sem foto não baixa nada', async () => {
    const s = await scenario()
    const oldPath = `${s.companyId}/${s.accountId}/antiga.jpg`
    await db()
      .update(schema.account)
      .set({ avatarPath: oldPath, avatarSourceId: 'antiga' })
      .where(eq(schema.account.id, s.accountId))
    const deps = fakeDeps({ instagram: fakeInstagram({ profile: profile({ avatarUrl: null, avatarSourceId: null }) }) })

    expect(await refreshProfile(deps, { companyId: s.companyId, accountId: s.accountId })).toBe('ok')
    expect(deps.avatars.downloads).toHaveLength(0)
    expect(deps.avatars.puts).toHaveLength(0)
    expect((await snapshotsOfAccount(s.accountId))[0]!.avatarPath).toBe(oldPath)
    expect(await getAccount(s.accountId)).toMatchObject({ avatarPath: oldPath, avatarSourceId: 'antiga' })
  })

  it('not_found marca a conta e não grava snapshot', async () => {
    const s = await scenario()
    const deps = fakeDeps({ instagram: fakeInstagram({ profile: null }) })

    expect(await refreshProfile(deps, { companyId: s.companyId, accountId: s.accountId })).toBe('not_found')
    expect((await getAccount(s.accountId)).status).toBe('not_found')
    expect(await snapshotsOfAccount(s.accountId)).toHaveLength(0)
    expect(deps.avatars.downloads).toHaveLength(0)
  })

  it('perfil que volta reativa a conta; paused continua paused', async () => {
    const back = await scenario('not_found')
    const paused = await scenario('paused')
    const deps = fakeDeps({ instagram: fakeInstagram({ profile: profile() }) })

    expect(await refreshProfile(deps, { companyId: back.companyId, accountId: back.accountId })).toBe('ok')
    expect(await refreshProfile(deps, { companyId: paused.companyId, accountId: paused.accountId })).toBe('ok')
    expect((await getAccount(back.accountId)).status).toBe('active')
    expect((await getAccount(paused.accountId)).status).toBe('paused')
  })

  it('pessoa com o @ como nome ganha o nome do perfil; renomeada à mão fica como está', async () => {
    const u = await newCompany()
    const byHandle = await insertAccount(u, { kind: 'rival', handle: 'dra.julianasmile' })
    const renamed = await insertAccount(u, { kind: 'rival', handle: 'outra.clinica' })
    const creatorOf = async (accountId: string) => (await getAccount(accountId)).creatorId!
    await db()
      .update(schema.creator)
      .set({ displayName: 'dra.julianasmile' })
      .where(eq(schema.creator.id, await creatorOf(byHandle)))
    await db()
      .update(schema.creator)
      .set({ displayName: 'Clínica da Ana' })
      .where(eq(schema.creator.id, await creatorOf(renamed)))
    const deps = fakeDeps({ instagram: fakeInstagram({ profile: profile({ displayName: 'Dra. Juliana' }) }) })

    expect(await refreshProfile(deps, { companyId: u.companyId, accountId: byHandle })).toBe('ok')
    expect(await refreshProfile(deps, { companyId: u.companyId, accountId: renamed })).toBe('ok')

    const nameOf = async (accountId: string) =>
      (await db().select().from(schema.creator).where(eq(schema.creator.id, await creatorOf(accountId))))[0]!.displayName
    expect(await nameOf(byHandle)).toBe('Dra. Juliana')
    expect(await nameOf(renamed)).toBe('Clínica da Ana')
  })

  it('perfil sem nome não apaga o nome da pessoa; conta reference (sem pessoa) passa', async () => {
    const u = await newCompany()
    const rival = await insertAccount(u, { kind: 'rival', handle: 'semnome' })
    const ref = await insertAccount(u, { kind: 'reference', handle: 'referencia' })
    const creatorId = (await getAccount(rival)).creatorId!
    await db().update(schema.creator).set({ displayName: 'semnome' }).where(eq(schema.creator.id, creatorId))
    const deps = fakeDeps({ instagram: fakeInstagram({ profile: profile({ displayName: '' }) }) })

    expect(await refreshProfile(deps, { companyId: u.companyId, accountId: rival })).toBe('ok')
    expect(await refreshProfile(deps, { companyId: u.companyId, accountId: ref })).toBe('ok')
    const [c] = await db().select().from(schema.creator).where(eq(schema.creator.id, creatorId))
    expect(c!.displayName).toBe('semnome')
  })

  it('conta removida → account_deleted', async () => {
    const u = await newCompany()
    const deps = fakeDeps()
    expect(await refreshProfile(deps, { companyId: u.companyId, accountId: randomUUID() })).toBe('account_deleted')
    expect(deps.instagram.calls.fetchProfile).toHaveLength(0)
  })

  it('erro do Apify propaga', async () => {
    const s = await scenario()
    const deps = fakeDeps()
    deps.instagram.fetchProfile = async () => {
      throw new Error('apify fora do ar')
    }
    await expect(refreshProfile(deps, { companyId: s.companyId, accountId: s.accountId })).rejects.toThrow(
      'apify fora do ar',
    )
    expect(await snapshotsOfAccount(s.accountId)).toHaveLength(0)
  })
})

describe('createAvatarStore', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('constantes do spec', () => {
    expect(AVATAR_MAX_BYTES).toBe(5 * 1024 * 1024)
    expect(AVATAR_TIMEOUT_MS).toBe(15_000)
    expect(AVATAR_BUCKET).toBe('avatars')
  })

  it('put faz POST no Storage com a chave de serviço e upsert', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const store = createAvatarStore({ supabaseUrl: 'http://sb.test', serviceRoleKey: 'srk' })
    const bytes = new Uint8Array([1, 2, 3])

    await store.put('c/a/x.jpg', bytes, 'image/png')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://sb.test/storage/v1/object/avatars/c/a/x.jpg')
    expect(init.method).toBe('POST')
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer srk',
      apikey: 'srk',
      'x-upsert': 'true',
      'content-type': 'image/png',
    })
    expect(init.body).toBe(bytes)
  })

  it('put lança com status não-2xx', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 400 })))
    const store = createAvatarStore({ supabaseUrl: 'http://sb.test', serviceRoleKey: 'srk' })
    await expect(store.put('c/a/x.jpg', new Uint8Array([1]), 'image/jpeg')).rejects.toThrow(/400/)
  })

  it('download devolve bytes e content-type; tipo fora da lista vira image/jpeg', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array([9, 8, 7]), { headers: { 'content-type': 'image/webp' } })),
    )
    const store = createAvatarStore({ supabaseUrl: 'http://sb.test', serviceRoleKey: 'srk' })
    const r = await store.download('https://cdn.test/x.jpg')
    expect([...r.bytes]).toEqual([9, 8, 7])
    expect(r.contentType).toBe('image/webp')

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'text/html; charset=utf-8' } })),
    )
    expect((await store.download('https://cdn.test/x.jpg')).contentType).toBe('image/jpeg')
  })

  it('download usa timeout e lança com status não-2xx', async () => {
    const fetchMock = vi.fn(async () => new Response('x', { status: 404 }))
    vi.stubGlobal('fetch', fetchMock)
    const store = createAvatarStore({ supabaseUrl: 'http://sb.test', serviceRoleKey: 'srk' })
    await expect(store.download('https://cdn.test/x.jpg')).rejects.toThrow(/404/)
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('download acima de 5 MB lança (pelo content-length e pelo corpo)', async () => {
    const store = createAvatarStore({ supabaseUrl: 'http://sb.test', serviceRoleKey: 'srk' })
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(new Uint8Array([1]), { headers: { 'content-length': String(AVATAR_MAX_BYTES + 1) } }),
      ),
    )
    await expect(store.download('https://cdn.test/x.jpg')).rejects.toThrow(/5 MB|grande|bytes/)

    // Sem content-length confiável: conta o corpo.
    const big = new Uint8Array(AVATAR_MAX_BYTES + 1)
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            new ReadableStream({
              start(c) {
                c.enqueue(big)
                c.close()
              },
            }),
          ),
      ),
    )
    await expect(store.download('https://cdn.test/x.jpg')).rejects.toThrow(/5 MB|grande|bytes/)
  })
})
