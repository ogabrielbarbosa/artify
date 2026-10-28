import { describe, expect, it } from 'vitest'
import { createApi } from '../src/lib/api'

type Call = { url: string; init: RequestInit }

function setup(responses: Array<Response | Error>, opts: { refreshed?: string | null; company?: string | null } = {}) {
  const calls: Call[] = []
  let resets = 0
  let company: string | null = opts.company === undefined ? 'co-1' : opts.company
  const api = createApi({
    apiUrl: 'http://api.test',
    fetch: async (url, init) => {
      calls.push({ url: String(url), init: init ?? {} })
      const next = responses.shift()
      if (!next) throw new Error('sem resposta')
      if (next instanceof Error) throw next
      return next
    },
    getToken: async () => 'tok-1',
    refresh: async () => (opts.refreshed === undefined ? 'tok-2' : opts.refreshed),
    getCompanyId: async () => company,
    resetCompany: async () => {
      resets++
      company = null
    },
  })
  return { api, calls, resets: () => resets }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const headersOf = (c: Call) => new Headers(c.init.headers)

describe('addInspiration', () => {
  it('POST /v1/accounts com kind rival, token, company e x-client', async () => {
    const { api, calls } = setup([json(201, { account: { id: 'a1' } })])
    expect(await api.addInspiration('https://www.instagram.com/maria/', 'Maria')).toEqual({ ok: true, already: false })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('http://api.test/v1/accounts')
    expect(calls[0]!.init.method).toBe('POST')
    const h = headersOf(calls[0]!)
    expect(h.get('authorization')).toBe('Bearer tok-1')
    expect(h.get('x-company-id')).toBe('co-1')
    expect(h.get('x-client')).toBe('extension')
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      input: 'https://www.instagram.com/maria/',
      kind: 'rival',
      displayName: 'Maria',
    })
  })

  it('sem nome não manda displayName', async () => {
    const { api, calls } = setup([json(201, {})])
    await api.addInspiration('maria', null)
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ input: 'maria', kind: 'rival' })
  })

  it('401 → renova e repete uma vez com o token novo', async () => {
    const { api, calls } = setup([json(401, { error: 'unauthorized' }), json(201, {})])
    expect(await api.addInspiration('maria', null)).toEqual({ ok: true, already: false })
    expect(headersOf(calls[1]!).get('authorization')).toBe('Bearer tok-2')
  })

  it('401 de novo depois de renovar → signed_out', async () => {
    const { api } = setup([json(401, {}), json(401, {})])
    expect(await api.addInspiration('maria', null)).toEqual({ ok: false, error: 'signed_out' })
  })

  it('refresh falhou → signed_out sem repetir', async () => {
    const { api, calls } = setup([json(401, {})], { refreshed: null })
    expect(await api.addInspiration('maria', null)).toEqual({ ok: false, error: 'signed_out' })
    expect(calls).toHaveLength(1)
  })

  it('403 com company escolhida → volta para a própria e repete sem x-company-id', async () => {
    const { api, calls, resets } = setup([json(403, { error: 'forbidden' }), json(201, {})])
    expect(await api.addInspiration('maria', null)).toEqual({ ok: true, already: false })
    expect(resets()).toBe(1)
    expect(headersOf(calls[1]!).get('x-company-id')).toBeNull()
  })

  it('409 account_exists → já era inspiração (não é falha)', async () => {
    const { api } = setup([json(409, { error: 'account_exists' })])
    expect(await api.addInspiration('maria', null)).toEqual({ ok: true, already: true })
  })

  it('outro erro da api → o código dela', async () => {
    const { api } = setup([json(400, { error: 'invalid_handle' })])
    expect(await api.addInspiration('???', null)).toEqual({ ok: false, error: 'invalid_handle' })
  })

  it('fetch lança → offline', async () => {
    const { api } = setup([new TypeError('Failed to fetch')])
    expect(await api.addInspiration('maria', null)).toEqual({ ok: false, error: 'offline' })
  })

  it('sem token → signed_out sem chamar a api', async () => {
    const calls: unknown[] = []
    const api = createApi({
      apiUrl: 'http://api.test',
      fetch: async () => {
        calls.push(1)
        return json(201, {})
      },
      getToken: async () => null,
      refresh: async () => null,
      getCompanyId: async () => null,
      resetCompany: async () => {},
    })
    expect(await api.addInspiration('maria', null)).toEqual({ ok: false, error: 'signed_out' })
    expect(calls).toHaveLength(0)
  })
})

describe('me', () => {
  it('GET /v1/me → e-mail, company e companies', async () => {
    const { api } = setup([
      json(200, {
        user: { email: 'dev@teste.dev' },
        company: { id: 'co-1', name: 'Estúdio' },
        companies: [{ id: 'co-1', name: 'Estúdio' }],
      }),
    ])
    expect(await api.me()).toEqual({
      email: 'dev@teste.dev',
      companyId: 'co-1',
      companyName: 'Estúdio',
      companies: [{ id: 'co-1', name: 'Estúdio' }],
    })
  })

  it('sem sessão → null', async () => {
    const { api } = setup([json(401, {}), json(401, {})])
    expect(await api.me()).toBeNull()
  })
})
