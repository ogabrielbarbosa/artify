import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => nav }))

const hard = vi.hoisted(() => ({ navigateTo: vi.fn() }))
vi.mock('../../src/lib/navigate', () => hard)

const oauth = vi.hoisted(() => ({
  getAuthorizationDetails: vi.fn(),
  approveAuthorization: vi.fn(),
  denyAuthorization: vi.fn(),
}))
const auth = vi.hoisted(() => ({ getClaims: vi.fn(), signOut: vi.fn() }))
const companies = vi.hoisted(() => ({ rows: [] as { name: string }[] }))
vi.mock('../../src/lib/supabase-browser', () => ({
  getSupabaseBrowser: () => ({
    auth: { ...auth, oauth },
    from: () => ({ select: () => ({ limit: async () => ({ data: companies.rows, error: null }) }) }),
  }),
}))

import { ConsentCard } from '../../src/components/oauth/ConsentCard'

const ID = 'abc123'
const loginNext = `/login?next=${encodeURIComponent(`/oauth/consentimento?authorization_id=${ID}`)}`
const details = {
  authorization_id: ID,
  redirect_uri: 'https://chatgpt.com/connector/oauth/callback',
  client: { id: 'c-1', name: 'ChatGPT', uri: '', logo_uri: '' },
  user: { id: 'u-1', email: 'gabriel@clinicasorriso.com.br' },
  scope: 'email',
}

beforeEach(() => {
  auth.getClaims.mockResolvedValue({ data: { claims: { sub: 'u-1', email: 'gabriel@clinicasorriso.com.br' } }, error: null })
  oauth.getAuthorizationDetails.mockResolvedValue({ data: details, error: null })
  companies.rows = [{ name: 'Clínica Sorriso' }]
})

afterEach(() => {
  vi.resetAllMocks()
})

describe('ConsentCard', () => {
  it('consentimento sem sessão manda ao login com next preservando authorization_id', async () => {
    auth.getClaims.mockResolvedValue({ data: null, error: null })
    render(<ConsentCard authorizationId={ID} />)
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(loginNext))
    expect(oauth.getAuthorizationDetails).not.toHaveBeenCalled()
  })

  it('mostra o cliente, a conta logada, o projeto e o que ele poderá fazer', async () => {
    render(<ConsentCard authorizationId={ID} />)
    expect(await screen.findByRole('heading', { name: 'ChatGPT quer acessar sua conta' })).toBeInTheDocument()
    expect(screen.getByText('gabriel@clinicasorriso.com.br')).toBeInTheDocument()
    expect(screen.getByText('no projeto Clínica Sorriso')).toBeInTheDocument()
    expect(screen.getByText('Ler posts e métricas')).toBeInTheDocument()
    expect(screen.getByText('Adicionar contas e disparar coletas')).toBeInTheDocument()
    expect(screen.getByText('Criar e editar a pipeline')).toBeInTheDocument()
    expect(screen.getByText('Depois volta para chatgpt.com')).toBeInTheDocument()
    expect(oauth.getAuthorizationDetails).toHaveBeenCalledWith(ID)
  })

  it('Permitir chama approveAuthorization e segue o redirect', async () => {
    oauth.approveAuthorization.mockResolvedValue({
      data: { redirect_url: 'https://chatgpt.com/connector/oauth/callback?code=xyz&state=s' },
      error: null,
    })
    render(<ConsentCard authorizationId={ID} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Permitir' }))
    expect(oauth.approveAuthorization).toHaveBeenCalledWith(ID, { skipBrowserRedirect: true })
    await waitFor(() =>
      expect(hard.navigateTo).toHaveBeenCalledWith('https://chatgpt.com/connector/oauth/callback?code=xyz&state=s'),
    )
  })

  it('Negar chama denyAuthorization e segue o redirect', async () => {
    oauth.denyAuthorization.mockResolvedValue({
      data: { redirect_url: 'https://chatgpt.com/connector/oauth/callback?error=access_denied' },
      error: null,
    })
    render(<ConsentCard authorizationId={ID} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Negar' }))
    expect(oauth.denyAuthorization).toHaveBeenCalledWith(ID, { skipBrowserRedirect: true })
    await waitFor(() => expect(hard.navigateTo).toHaveBeenCalledWith(expect.stringContaining('error=access_denied')))
    expect(oauth.approveAuthorization).not.toHaveBeenCalled()
  })

  it('"Não é você?" sai e volta ao login com o mesmo next', async () => {
    auth.signOut.mockResolvedValue({ error: null })
    render(<ConsentCard authorizationId={ID} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Não é você?' }))
    expect(auth.signOut).toHaveBeenCalled()
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(loginNext))
  })

  it('pedido já consentido redireciona direto', async () => {
    oauth.getAuthorizationDetails.mockResolvedValue({ data: { redirect_url: 'https://cliente/cb?code=1' }, error: null })
    render(<ConsentCard authorizationId={ID} />)
    await waitFor(() => expect(hard.navigateTo).toHaveBeenCalledWith('https://cliente/cb?code=1'))
  })

  it('pedido inválido ou expirado → mensagem de erro, sem botões', async () => {
    oauth.getAuthorizationDetails.mockResolvedValue({ data: null, error: Object.assign(new Error('authorization not found'), { status: 404 }) })
    render(<ConsentCard authorizationId={ID} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Pedido inválido ou expirado')
    expect(screen.queryByRole('button', { name: 'Permitir' })).not.toBeInTheDocument()
  })

  it('sem authorization_id → mensagem de erro', async () => {
    render(<ConsentCard authorizationId={null} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Pedido inválido ou expirado')
    expect(auth.getClaims).not.toHaveBeenCalled()
  })

  it('falha ao aprovar mostra erro e não redireciona', async () => {
    oauth.approveAuthorization.mockResolvedValue({ data: null, error: new Error('boom') })
    render(<ConsentCard authorizationId={ID} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Permitir' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível concluir')
    expect(hard.navigateTo).not.toHaveBeenCalled()
  })
})
