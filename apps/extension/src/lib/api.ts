import type { AddResult, Company } from './messages'

export type Me = { email: string; companyId: string; companyName: string; companies: Company[] }

export type ApiDeps = {
  apiUrl: string
  fetch: (url: string, init: RequestInit) => Promise<Response>
  getToken: () => Promise<string | null>
  /** Renova a sessão; null quando não deu (sessão vencida ou revogada). */
  refresh: () => Promise<string | null>
  getCompanyId: () => Promise<string | null>
  /** A company escolhida deixou de dar acesso: volta para a própria (sem `x-company-id`). */
  resetCompany: () => Promise<void>
}

export type Api = {
  addInspiration: (input: string, displayName: string | null) => Promise<AddResult>
  me: () => Promise<Me | null>
}

type Outcome = { res: Response } | { error: 'signed_out' | 'offline' }

/** Cliente do `/v1` da api com a sessão da extensão (a mesma rota do web, marcada com `x-client: extension`). */
export function createApi(deps: ApiDeps): Api {
  async function send(path: string, init: RequestInit, token: string, companyId: string | null) {
    const headers = new Headers(init.headers)
    headers.set('authorization', `Bearer ${token}`)
    headers.set('x-client', 'extension')
    if (companyId) headers.set('x-company-id', companyId)
    return deps.fetch(`${deps.apiUrl}${path}`, { ...init, headers })
  }

  /** 401 → renova e repete uma vez; 403 com company escolhida → volta para a própria e repete uma vez. */
  async function call(path: string, init: RequestInit): Promise<Outcome> {
    let token = await deps.getToken()
    if (!token) return { error: 'signed_out' }
    let companyId = await deps.getCompanyId()
    try {
      let res = await send(path, init, token, companyId)
      if (res.status === 401) {
        token = await deps.refresh()
        if (!token) return { error: 'signed_out' }
        res = await send(path, init, token, companyId)
        if (res.status === 401) return { error: 'signed_out' }
      }
      if (res.status === 403 && companyId) {
        await deps.resetCompany()
        companyId = null
        res = await send(path, init, token, companyId)
      }
      return { res }
    } catch {
      return { error: 'offline' }
    }
  }

  return {
    async addInspiration(input, displayName) {
      const body = { input, kind: 'rival', ...(displayName ? { displayName } : {}) }
      const out = await call('/v1/accounts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if ('error' in out) return { ok: false, error: out.error }
      if (out.res.ok) return { ok: true, already: false }
      const code = ((await out.res.json().catch(() => null)) as { error?: unknown } | null)?.error
      if (code === 'account_exists') return { ok: true, already: true }
      return { ok: false, error: typeof code === 'string' ? code : 'failed' }
    },

    async me() {
      const out = await call('/v1/me', { method: 'GET' })
      if ('error' in out || !out.res.ok) return null
      const body = (await out.res.json()) as {
        user: { email: string }
        company: { id: string; name: string }
        companies?: Company[]
      }
      return {
        email: body.user.email,
        companyId: body.company.id,
        companyName: body.company.name,
        companies: (body.companies ?? []).map(({ id, name }) => ({ id, name })),
      }
    },
  }
}
