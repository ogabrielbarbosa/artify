import { describe, expect, it, vi } from 'vitest'
import { createPageHandler } from '../src/content/page-handlers'

const profile = { id: '123', handle: 'scofieldmastering', name: 'Scofield', avatar: 'a.jpg', followingCount: 13, canListFollowing: true }

function setup(url: string, over: { canList?: boolean; fail?: boolean } = {}) {
  const ig = {
    profile: vi.fn(async () => {
      if (over.fail) throw new Error('instagram_429')
      return { ...profile, canListFollowing: over.canList ?? true }
    }),
    following: vi.fn(async (_id: string, maxId: string | null) => ({
      users: [{ handle: 'luanaalago', name: 'Luana', avatar: null, verified: false }],
      nextMaxId: maxId ? null : '50',
    })),
  }
  const doc = new DOMParser().parseFromString('<main><h1> João Silva </h1></main>', 'text/html')
  return { handle: createPageHandler({ url: () => url, doc: () => doc, ig }), ig }
}

describe('page:info', () => {
  it('Instagram: perfil da página com nome, foto e a contagem de seguidos', async () => {
    const { handle } = setup('https://www.instagram.com/scofieldmastering/')
    expect(await handle({ type: 'page:info' })).toEqual({
      platform: 'instagram',
      handle: 'scofieldmastering',
      name: 'Scofield',
      avatar: 'a.jpg',
      following: { available: true, count: 13 },
    })
  })

  it('Instagram privado → lista indisponível', async () => {
    const { handle } = setup('https://www.instagram.com/x/', { canList: false })
    expect(await handle({ type: 'page:info' })).toMatchObject({ following: { available: false, reason: 'private' } })
  })

  it('a API do Instagram falhou → ainda dá o perfil pela URL, sem lista', async () => {
    const { handle } = setup('https://www.instagram.com/x/', { fail: true })
    expect(await handle({ type: 'page:info' })).toEqual({
      platform: 'instagram',
      handle: 'x',
      name: null,
      avatar: null,
      following: { available: false, reason: 'failed' },
    })
  })

  it('LinkedIn: nome do h1, sem lista (a rede não mostra)', async () => {
    const { handle, ig } = setup('https://www.linkedin.com/in/joao-silva/')
    expect(await handle({ type: 'page:info' })).toEqual({
      platform: 'linkedin',
      handle: 'joao-silva',
      name: 'João Silva',
      avatar: null,
      following: { available: false, reason: 'unsupported' },
    })
    expect(ig.profile).not.toHaveBeenCalled()
  })

  it('fora de perfil → null', async () => {
    const { handle } = setup('https://www.instagram.com/explore/')
    expect(await handle({ type: 'page:info' })).toBeNull()
  })
})

describe('page:following', () => {
  it('pagina com o cursor e reaproveita o id do perfil', async () => {
    const { handle, ig } = setup('https://www.instagram.com/scofieldmastering/')
    expect(await handle({ type: 'page:following', maxId: null })).toEqual({
      users: [{ handle: 'luanaalago', name: 'Luana', avatar: null, verified: false }],
      nextMaxId: '50',
    })
    await handle({ type: 'page:following', maxId: '50' })
    expect(ig.profile).toHaveBeenCalledTimes(1)
    expect(ig.following).toHaveBeenLastCalledWith('123', '50')
  })

  it('falhou → { error }', async () => {
    const { handle } = setup('https://www.instagram.com/x/', { fail: true })
    expect(await handle({ type: 'page:following', maxId: null })).toEqual({ error: 'failed' })
  })
})
