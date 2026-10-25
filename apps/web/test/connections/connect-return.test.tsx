import { render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({ replace: vi.fn(), params: new URLSearchParams() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  useSearchParams: () => nav.params,
}))
const api = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('../../src/lib/api', async (orig) => ({ ...(await orig<object>()), apiFetch: api.fetch }))

const { ConnectReturn } = await import('../../src/components/networks/ConnectReturn')
const { ApiError } = await import('../../src/lib/api')
const { NONCE_KEY, RETURN_KEY, startConnection } = await import('../../src/lib/queries/networks')
const { needsOnboarding } = await import('../../src/components/shell/AppShell')

beforeEach(() => {
  nav.replace.mockReset()
  api.fetch.mockReset()
  sessionStorage.clear()
  localStorage.clear()
})

describe('ConnectReturn', () => {
  // App instalado: a rede pode devolver em outra janela (a aba do navegador), sem o sessionStorage.
  it('volta em outra janela do mesmo navegador: usa o nonce do localStorage', async () => {
    localStorage.setItem(NONCE_KEY, 'nonce-2')
    nav.params = new URLSearchParams('rede=instagram&code=abc&state=st')
    api.fetch.mockResolvedValue({ platform: 'instagram', returnTo: '/conexoes' })
    render(<ConnectReturn />)
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/conexoes?rede=instagram&resultado=ok'))
    expect(api.fetch).toHaveBeenCalledWith('/v1/connections/instagram/complete', {
      method: 'POST',
      json: { code: 'abc', state: 'st', nonce: 'nonce-2' },
    })
    expect(localStorage.getItem(NONCE_KEY)).toBeNull()
  })

  it('sem nonce nenhum: nem chama a api e explica que voltou em outra janela', async () => {
    nav.params = new URLSearchParams('rede=instagram&code=abc&state=st')
    render(<ConnectReturn />)
    await waitFor(() =>
      expect(nav.replace).toHaveBeenCalledWith('/conexoes?rede=instagram&resultado=erro&motivo=other_window'),
    )
    expect(api.fetch).not.toHaveBeenCalled()
  })

  it('conclui com code, state e o nonce guardado; volta para o returnTo', async () => {
    sessionStorage.setItem(NONCE_KEY, 'nonce-1')
    window.history.replaceState(null, '', '/conexoes/retorno?rede=instagram&code=abc&state=st')
    nav.params = new URLSearchParams('rede=instagram&code=abc&state=st')
    // Antes de qualquer requisição o code e o state já saíram da barra de endereço.
    api.fetch.mockImplementation(async () => {
      expect(window.location.search).toBe('')
      return { platform: 'instagram', returnTo: '/onboarding?passo=1' }
    })
    render(<ConnectReturn />)
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/onboarding?passo=1&rede=instagram&resultado=ok'))
    expect(api.fetch).toHaveBeenCalledWith('/v1/connections/instagram/complete', {
      method: 'POST',
      json: { code: 'abc', state: 'st', nonce: 'nonce-1' },
    })
    expect(sessionStorage.getItem(NONCE_KEY)).toBeNull()
  })

  it('erro do complete volta com o motivo', async () => {
    sessionStorage.setItem(NONCE_KEY, 'nonce-1')
    nav.params = new URLSearchParams('rede=instagram&code=abc&state=st')
    api.fetch.mockRejectedValue(new ApiError(400, 'state_invalid'))
    render(<ConnectReturn />)
    await waitFor(() =>
      expect(nav.replace).toHaveBeenCalledWith('/conexoes?rede=instagram&resultado=erro&motivo=state_invalid'),
    )
  })

  it('erro volta para onde a pessoa começou (onboarding), não para /conexoes', async () => {
    sessionStorage.setItem(NONCE_KEY, 'nonce-1')
    sessionStorage.setItem(RETURN_KEY, '/onboarding?passo=1')
    nav.params = new URLSearchParams('rede=linkedin&code=abc&state=st')
    api.fetch.mockRejectedValue(new ApiError(409, 'account_exists'))
    render(<ConnectReturn />)
    await waitFor(() =>
      expect(nav.replace).toHaveBeenCalledWith('/onboarding?passo=1&rede=linkedin&resultado=erro&motivo=account_exists'),
    )
    expect(sessionStorage.getItem(RETURN_KEY)).toBeNull()
  })

  it('cancelou na rede: não chama a api', async () => {
    nav.params = new URLSearchParams('rede=linkedin&error=access_denied&state=st')
    render(<ConnectReturn />)
    await waitFor(() =>
      expect(nav.replace).toHaveBeenCalledWith('/conexoes?rede=linkedin&resultado=erro&motivo=access_denied'),
    )
    expect(api.fetch).not.toHaveBeenCalled()
  })
})

describe('startConnection', () => {
  it('guarda o nonce na aba e vai para a rede com o returnTo', async () => {
    api.fetch.mockResolvedValue({ authorizeUrl: 'https://www.instagram.com/oauth/authorize?state=x', nonce: 'n-2' })
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    await startConnection('instagram', '/onboarding?passo=1')
    expect(api.fetch).toHaveBeenCalledWith('/v1/connections/instagram/start', { method: 'POST', json: { returnTo: '/onboarding?passo=1' } })
    expect(sessionStorage.getItem(NONCE_KEY)).toBe('n-2')
    expect(sessionStorage.getItem(RETURN_KEY)).toBe('/onboarding?passo=1')
    // Cópia no localStorage: o app instalado pode receber a volta numa janela do navegador.
    expect(localStorage.getItem(NONCE_KEY)).toBe('n-2')
    expect(localStorage.getItem(RETURN_KEY)).toBe('/onboarding?passo=1')
    expect(assign).toHaveBeenCalledWith('https://www.instagram.com/oauth/authorize?state=x')
    vi.unstubAllGlobals()
  })
})

describe('página de retorno', () => {
  it('não manda Referer (o code vai na URL)', async () => {
    const page = await import('../../src/app/(app)/conexoes/retorno/page')
    expect(page.metadata).toMatchObject({ referrer: 'no-referrer' })
    // A antiga fica um ciclo (api antiga ainda manda para lá).
    const old = await import('../../src/app/(app)/conectar/redes/retorno/page')
    expect(old.metadata).toMatchObject({ referrer: 'no-referrer' })
    expect(old.default).toBe(page.default)
  })
})

describe('trava do onboarding no AppShell', () => {
  const sem = { ownAccount: null, actingAsAdmin: false } as unknown as Parameters<typeof needsOnboarding>[0]
  it('sem conta própria manda para o onboarding', () => {
    expect(needsOnboarding(sem, '/pipeline')).toBe(true)
    expect(needsOnboarding(sem, '/conexoes')).toBe(true)
  })
  it('LinkedIn conectado antes de achar o perfil já passou do onboarding', () => {
    expect(needsOnboarding({ ...sem, hasConnection: true }, '/pipeline')).toBe(false)
  })
  it('a volta do OAuth passa: é ela que cria a primeira conta própria', () => {
    expect(needsOnboarding(sem, '/conexoes/retorno')).toBe(false)
    expect(needsOnboarding(sem, '/conectar/redes/retorno')).toBe(false)
  })
})
