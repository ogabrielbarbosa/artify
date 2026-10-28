import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  refreshSession: vi.fn(),
}))
vi.mock('../src/lib/supabase-browser', () => ({
  getSupabaseBrowser: () => ({ auth }),
}))

import { ApiError, apiFetch, setActingCompany } from '../src/lib/api'

const session = (token: string) => ({ data: { session: { access_token: token } }, error: null })
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const fetchMock = vi.fn<typeof fetch>()

function headersOf(call: number): Headers {
  return new Headers(fetchMock.mock.calls[call]![1]!.headers)
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://api.test')
  vi.stubGlobal('fetch', fetchMock)
  auth.getSession.mockResolvedValue(session('tok-1'))
  auth.refreshSession.mockResolvedValue(session('tok-2'))
  window.history.replaceState(null, '', '/biblioteca?formato=reel')
  setActingCompany(null)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  fetchMock.mockReset()
  auth.getSession.mockReset()
  auth.refreshSession.mockReset()
})

describe('apiFetch', () => {
  it('manda Bearer e x-company-id quando há company atuante', async () => {
    setActingCompany('c-123')
    fetchMock.mockResolvedValueOnce(json(200, { ok: true }))

    const out = await apiFetch<{ ok: boolean }>('/v1/me')

    expect(out).toEqual({ ok: true })
    expect(fetchMock.mock.calls[0]![0]).toBe('http://api.test/v1/me')
    const h = headersOf(0)
    expect(h.get('authorization')).toBe('Bearer tok-1')
    expect(h.get('x-company-id')).toBe('c-123')
  })

  it('sem company atuante não manda x-company-id', async () => {
    fetchMock.mockResolvedValueOnce(json(200, {}))
    await apiFetch('/v1/me')
    expect(headersOf(0).has('x-company-id')).toBe(false)
  })

  it('companyId explícito vence a company atuante (e null omite o header)', async () => {
    setActingCompany('c-global')
    fetchMock.mockImplementation(async () => json(200, {}))
    await apiFetch('/v1/me', { companyId: 'c-explicita' })
    await apiFetch('/v1/me', { companyId: null })
    expect(headersOf(0).get('x-company-id')).toBe('c-explicita')
    expect(headersOf(1).has('x-company-id')).toBe(false)
  })

  it('o header é o da hora da chamada, mesmo se a company mudar durante o getSession', async () => {
    setActingCompany('c-a')
    let release!: () => void
    auth.getSession.mockReturnValueOnce(new Promise((r) => (release = () => r(session('tok-1')))))
    fetchMock.mockImplementation(async () => json(200, {}))
    const p = apiFetch('/v1/accounts')
    setActingCompany('c-b')
    release()
    await p
    expect(headersOf(0).get('x-company-id')).toBe('c-a')
  })

  it('json vira corpo JSON com content-type', async () => {
    fetchMock.mockResolvedValueOnce(json(201, { id: 'a' }))
    await apiFetch('/v1/accounts', { method: 'POST', json: { handle: '@x' } })
    const init = fetchMock.mock.calls[0]![1]!
    expect(init.method).toBe('POST')
    expect(init.body).toBe(JSON.stringify({ handle: '@x' }))
    expect(headersOf(0).get('content-type')).toBe('application/json')
  })

  it('204 devolve undefined', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await expect(apiFetch('/v1/accounts/1', { method: 'DELETE' })).resolves.toBeUndefined()
  })

  it('em 401 renova a sessão e repete uma vez', async () => {
    fetchMock.mockResolvedValueOnce(json(401, { error: 'unauthorized' })).mockResolvedValueOnce(json(200, { ok: 1 }))

    const out = await apiFetch('/v1/me')

    expect(out).toEqual({ ok: 1 })
    expect(auth.refreshSession).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(headersOf(1).get('authorization')).toBe('Bearer tok-2')
  })

  it('401 de novo depois de renovar → /login?next=<rota> e ApiError', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, pathname: '/biblioteca', search: '?formato=reel', assign })
    fetchMock.mockResolvedValue(json(401, { error: 'unauthorized' }))

    await expect(apiFetch('/v1/me')).rejects.toMatchObject({ status: 401, code: 'unauthorized' })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(assign).toHaveBeenCalledWith(`/login?next=${encodeURIComponent('/biblioteca?formato=reel')}`)
  })

  it('renovação que falha não repete e vai para o login', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, pathname: '/dashboard', search: '', assign })
    auth.refreshSession.mockResolvedValue({ data: { session: null }, error: new Error('expired') })
    fetchMock.mockResolvedValue(json(401, { error: 'unauthorized' }))

    await expect(apiFetch('/v1/me')).rejects.toBeInstanceOf(ApiError)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(assign).toHaveBeenCalledWith(`/login?next=${encodeURIComponent('/dashboard')}`)
  })

  it('401 numa rota de auth não leva next (nada de /login?next=/login)', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, pathname: '/login', search: '?next=%2F', assign })
    auth.refreshSession.mockResolvedValue({ data: { session: null }, error: new Error('expired') })
    fetchMock.mockResolvedValue(json(401, { error: 'unauthorized' }))

    await expect(apiFetch('/v1/me')).rejects.toBeInstanceOf(ApiError)

    expect(assign).toHaveBeenCalledWith('/login')
  })

  it('converte { error } em ApiError(code)', async () => {
    fetchMock.mockResolvedValueOnce(json(409, { error: 'conflict' }))

    const err = await apiFetch('/v1/pipeline/1', { method: 'PATCH', json: {} }).catch((e: unknown) => e)

    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 409, code: 'conflict' })
  })

  it('erro sem corpo JSON vira ApiError(http_error)', async () => {
    fetchMock.mockResolvedValueOnce(new Response('boom', { status: 502 }))
    await expect(apiFetch('/v1/me')).rejects.toMatchObject({ status: 502, code: 'http_error' })
  })
})
