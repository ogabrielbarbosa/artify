export type Platform = 'instagram' | 'linkedin'

/** Mensagens dos content scripts e do popup para o service worker (os únicos que têm a sessão). */
export type Msg =
  | { type: 'status' }
  | { type: 'existing'; platform: Platform }
  | { type: 'add'; input: string; displayName: string | null }
  | { type: 'login' }
  | { type: 'signOut' }
  | { type: 'setCompany'; companyId: string }

export type Company = { id: string; name: string }
export type Status =
  | { signedIn: false }
  | { signedIn: true; email: string; companyId: string; companyName: string; companies: Company[] }
export type Existing = { handles: string[] }
export type AddResult = { ok: true; already: boolean } | { ok: false; error: string }

/** Mensagem do app web (`/extensao/conectar`) pelo `externally_connectable`. */
export type ConnectMessage = { type: 'autor:connect'; tokenHash: string; companyId: string }

/** Mensagens do popup para o content script da aba ativa (só ele enxerga a página e o login da rede). */
export type PageMsg = { type: 'page:info' } | { type: 'page:following'; maxId: string | null }

export type FollowUser = { handle: string; name: string | null; avatar: string | null; verified: boolean }
export type PageInfo = {
  platform: Platform
  handle: string
  name: string | null
  avatar: string | null
  following:
    | { available: true; count: number | null }
    | { available: false; reason: 'private' | 'unsupported' | 'failed' }
}
export type FollowingResult = { users: FollowUser[]; nextMaxId: string | null } | { error: 'failed' | 'private' }
