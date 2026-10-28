import { describe, expect, it } from 'vitest'
import { fetchFollowing, fetchIgProfile } from '../src/lib/instagram'

type Call = { url: string; init: RequestInit }
function fakeFetch(responses: Response[]) {
  const calls: Call[] = []
  const fetch = async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init })
    return responses.shift() ?? new Response('', { status: 500 })
  }
  return { fetch, calls }
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

// Formato da API web do Instagram (sintético, com os nomes de campo reais).
const profileBody = {
  data: {
    user: {
      id: '123',
      username: 'scofieldmastering',
      full_name: 'Scofield',
      profile_pic_url: 'https://cdn.ig/s.jpg',
      is_private: false,
      followed_by_viewer: false,
      edge_follow: { count: 13 },
    },
  },
}

describe('fetchIgProfile', () => {
  it('busca pelo @ com o app id do site e devolve id, nome, foto e se dá para ver a lista', async () => {
    const { fetch, calls } = fakeFetch([json(profileBody)])
    expect(await fetchIgProfile('scofieldmastering', fetch)).toEqual({
      id: '123',
      handle: 'scofieldmastering',
      name: 'Scofield',
      avatar: 'https://cdn.ig/s.jpg',
      followingCount: 13,
      canListFollowing: true,
    })
    expect(calls[0]!.url).toBe('/api/v1/users/web_profile_info/?username=scofieldmastering')
    expect(new Headers(calls[0]!.init.headers).get('x-ig-app-id')).toBe('936619743392459')
    expect(calls[0]!.init.credentials).toBe('include')
  })

  it('privado que você não segue → canListFollowing false', async () => {
    const body = structuredClone(profileBody)
    body.data.user.is_private = true
    const { fetch } = fakeFetch([json(body)])
    expect((await fetchIgProfile('x', fetch)).canListFollowing).toBe(false)
  })

  it('rota de perfil limitada (429) → lê o HTML do próprio perfil (id, nome do og:title e foto)', async () => {
    const html = `<html><head><meta property="og:title" content="Chris West (@chriswesst) • Fotos e vídeos do Instagram">
      <meta property="og:image" content="https://cdn.ig/c.jpg"></head><body><script>{"profilePage_71917265800"}</script></body></html>`
    const { fetch, calls } = fakeFetch([json({}, 429), new Response(html, { status: 200 })])
    expect(await fetchIgProfile('chriswesst', fetch)).toEqual({
      id: '71917265800',
      handle: 'chriswesst',
      name: 'Chris West',
      avatar: 'https://cdn.ig/c.jpg',
      followingCount: null,
      canListFollowing: true,
    })
    expect(calls[1]!.url).toBe('/chriswesst/')
  })

  it('os dois caminhos falham → erro', async () => {
    const { fetch } = fakeFetch([json({}, 429), new Response('<html></html>', { status: 200 })])
    await expect(fetchIgProfile('x', fetch)).rejects.toThrow('instagram_not_found')
  })
})

describe('fetchFollowing', () => {
  it('lista 50 por vez e devolve o cursor da próxima página', async () => {
    const { fetch, calls } = fakeFetch([
      json({
        users: [
          { username: 'luanaalago', full_name: 'Luana Lago', profile_pic_url: 'https://cdn.ig/l.jpg', is_verified: true },
          { username: 'lf_suzuki', full_name: '', profile_pic_url: 'https://cdn.ig/f.jpg' },
        ],
        next_max_id: '50',
      }),
    ])
    expect(await fetchFollowing('123', null, fetch)).toEqual({
      users: [
        { handle: 'luanaalago', name: 'Luana Lago', avatar: 'https://cdn.ig/l.jpg', verified: true },
        { handle: 'lf_suzuki', name: null, avatar: 'https://cdn.ig/f.jpg', verified: false },
      ],
      nextMaxId: '50',
    })
    expect(calls[0]!.url).toBe('/api/v1/friendships/123/following/?count=50')
  })

  it('segunda página manda o max_id; sem next_max_id é o fim', async () => {
    const { fetch, calls } = fakeFetch([json({ users: [], next_max_id: null })])
    expect(await fetchFollowing('123', '50', fetch)).toEqual({ users: [], nextMaxId: null })
    expect(calls[0]!.url).toBe('/api/v1/friendships/123/following/?count=50&max_id=50')
  })

  it('handle fora do padrão é ignorado', async () => {
    const { fetch } = fakeFetch([json({ users: [{ username: 'Com Espaço' }, { username: 'ok.user' }] })])
    expect((await fetchFollowing('1', null, fetch)).users.map((u) => u.handle)).toEqual(['ok.user'])
  })
})
