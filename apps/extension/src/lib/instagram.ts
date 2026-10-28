// API web do próprio Instagram, chamada de dentro da aba (mesma origem, com o login da pessoa no Instagram):
// as mesmas rotas que o site usa ao abrir um perfil e o modal "Seguindo". Não é API oficial: se mudar, a
// lista para de carregar e o "Adicionar" do perfil (que só depende da URL) segue funcionando.

/** App id público do site instagram.com (vai em toda chamada da API web). */
const IG_APP_ID = '936619743392459'
const HANDLE = /^[a-z0-9._]{1,30}$/

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export type IgProfile = {
  id: string
  handle: string
  name: string | null
  avatar: string | null
  followingCount: number | null
  /** Público, ou privado que você segue. */
  canListFollowing: boolean
}
export type FollowUser = { handle: string; name: string | null; avatar: string | null; verified: boolean }
export type FollowingPage = { users: FollowUser[]; nextMaxId: string | null }

async function get(path: string, fetch: Fetch): Promise<any> {
  const res = await fetch(path, { credentials: 'include', headers: { 'x-ig-app-id': IG_APP_ID } })
  if (!res.ok) throw new Error(`instagram_${res.status}`)
  return res.json()
}

/**
 * Perfil pelo @. A rota `web_profile_info` é a mais completa, mas o Instagram a limita (429) com frequência;
 * aí lê o HTML do próprio perfil (`/<handle>/`), que traz o id (`profilePage_<id>`), o nome e a foto.
 */
export async function fetchIgProfile(handle: string, fetch: Fetch): Promise<IgProfile> {
  try {
    return await fromProfileApi(handle, fetch)
  } catch {
    return fromProfileHtml(handle, fetch)
  }
}

async function fromProfileHtml(handle: string, fetch: Fetch): Promise<IgProfile> {
  const res = await fetch(`/${encodeURIComponent(handle)}/`, { credentials: 'include' })
  if (!res.ok) throw new Error(`instagram_${res.status}`)
  const html = await res.text()
  const id = /"profilePage_(\d+)"/.exec(html)?.[1]
  if (!id) throw new Error('instagram_not_found')
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const og = doc.querySelector('meta[property="og:title"]')?.getAttribute('content') ?? ''
  return {
    id,
    handle,
    name: /^(.+?)\s*\(@[^)]+\)/.exec(og)?.[1]?.trim() || null,
    avatar: doc.querySelector('meta[property="og:image"]')?.getAttribute('content') || null,
    followingCount: null,
    // O HTML não diz com segurança se é privado: a lista tenta e, se o Instagram recusar, avisa.
    canListFollowing: true,
  }
}

async function fromProfileApi(handle: string, fetch: Fetch): Promise<IgProfile> {
  const body = await get(`/api/v1/users/web_profile_info/?username=${encodeURIComponent(handle)}`, fetch)
  const u = body?.data?.user
  if (!u?.id) throw new Error('instagram_not_found')
  return {
    id: String(u.id),
    handle: String(u.username ?? handle).toLowerCase(),
    name: u.full_name || null,
    avatar: u.profile_pic_url || null,
    followingCount: typeof u.edge_follow?.count === 'number' ? u.edge_follow.count : null,
    canListFollowing: !u.is_private || Boolean(u.followed_by_viewer),
  }
}

export async function fetchFollowing(userId: string, maxId: string | null, fetch: Fetch): Promise<FollowingPage> {
  const query = maxId ? `count=50&max_id=${encodeURIComponent(maxId)}` : 'count=50'
  const body = await get(`/api/v1/friendships/${encodeURIComponent(userId)}/following/?${query}`, fetch)
  const users: FollowUser[] = []
  for (const u of body?.users ?? []) {
    const handle = String(u?.username ?? '').toLowerCase()
    if (!HANDLE.test(handle)) continue
    users.push({ handle, name: u.full_name || null, avatar: u.profile_pic_url || null, verified: Boolean(u.is_verified) })
  }
  return { users, nextMaxId: body?.next_max_id ? String(body.next_max_id) : null }
}
