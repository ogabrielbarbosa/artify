import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  updateUser: vi.fn(),
}))
vi.mock('../../src/lib/supabase-browser', () => ({
  getSupabaseBrowser: () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'tok' } }, error: null }),
      refreshSession: async () => ({ data: { session: null }, error: new Error('no') }),
      signInWithPassword: auth.signInWithPassword,
      updateUser: auth.updateUser,
    },
  }),
}))
vi.mock('../../src/lib/workspace', () => ({
  useWorkspace: () => ({
    userId: 'u-1',
    email: 'gabriel@clinicasorriso.com.br',
    name: 'Gabriel Barbosa',
    isPlatformAdmin: false,
    companyId: 'c-1',
    companyName: 'Clínica Sorriso',
    niche: 'Marketing para dentistas',
    actingAsAdmin: false,
    ownAccount: null,
  }),
}))

import ConfiguracoesPage from '../../src/app/(app)/configuracoes/page'
import { ToastProvider } from '../../src/components/ui'

const fetchMock = vi.fn<typeof fetch>()
const ok = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidate = vi.spyOn(qc, 'invalidateQueries')
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <ConfiguracoesPage />
      </ToastProvider>
    </QueryClientProvider>,
  )
  return { invalidate }
}

const calls = () => fetchMock.mock.calls.map(([url, init]) => ({ url: String(url), init }))

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = 'http://api.test'
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockImplementation(async (input, init) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
    if (String(input).endsWith('/v1/company')) return ok({ company: { id: 'c-1', name: body.name, niche: body.niche ?? null } })
    if (String(input).endsWith('/v1/profile')) return ok({ profile: { id: 'u-1', name: body.name } })
    return new Response(null, { status: 404 })
  })
  auth.signInWithPassword.mockResolvedValue({ error: null })
  auth.updateUser.mockResolvedValue({ error: null })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Configurações', () => {
  it('salvar projeto chama PATCH /v1/company com nome e nicho', async () => {
    const user = userEvent.setup()
    const { invalidate } = renderPage()
    const name = screen.getByLabelText('Nome do projeto')
    await user.clear(name)
    await user.type(name, 'Sorriso Prime')
    const niche = screen.getByLabelText('Nicho')
    await user.clear(niche)
    await user.type(niche, 'Odontologia estética')
    expect(screen.getByText('Seu assistente usa isso para entender seu conteúdo.')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Salvar' })[0]!)

    await waitFor(() => expect(calls().some((c) => c.url.endsWith('/v1/company'))).toBe(true))
    const call = calls().find((c) => c.url.endsWith('/v1/company'))!
    expect(call.init?.method).toBe('PATCH')
    expect(JSON.parse(String(call.init?.body))).toEqual({ name: 'Sorriso Prime', niche: 'Odontologia estética' })
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['me'] }))
  })

  it('nome do projeto vazio mostra erro e não envia', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.clear(screen.getByLabelText('Nome do projeto'))
    await user.click(screen.getAllByRole('button', { name: 'Salvar' })[0]!)
    expect(await screen.findByText('Informe o nome do projeto')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('salvar perfil chama PATCH /v1/profile e deixa o e-mail só leitura', async () => {
    const user = userEvent.setup()
    const { invalidate } = renderPage()
    expect(screen.getByLabelText('E-mail')).toBeDisabled()
    const name = screen.getByLabelText('Nome')
    await user.clear(name)
    await user.type(name, 'Gabi B')
    await user.click(screen.getAllByRole('button', { name: 'Salvar' })[1]!)
    await waitFor(() => expect(calls().some((c) => c.url.endsWith('/v1/profile'))).toBe(true))
    expect(JSON.parse(String(calls().find((c) => c.url.endsWith('/v1/profile'))!.init?.body))).toEqual({ name: 'Gabi B' })
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['me'] }))
  })

  it('trocar senha confere a atual e chama updateUser; nova curta não envia', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.type(screen.getByLabelText('Senha atual'), 'senhaantiga1')
    await user.type(screen.getByLabelText('Nova senha'), 'curta')
    await user.type(screen.getByLabelText('Confirmar nova senha'), 'curta')
    await user.click(screen.getByRole('button', { name: 'Trocar senha' }))
    expect(await screen.findByText(/pelo menos 8 caracteres/i, { selector: 'p[id$="-description"]' })).toBeInTheDocument()
    expect(auth.updateUser).not.toHaveBeenCalled()

    await user.clear(screen.getByLabelText('Nova senha'))
    await user.clear(screen.getByLabelText('Confirmar nova senha'))
    await user.type(screen.getByLabelText('Nova senha'), 'nova-senha-123!')
    await user.type(screen.getByLabelText('Confirmar nova senha'), 'nova-senha-123!')
    await user.click(screen.getByRole('button', { name: 'Trocar senha' }))
    await waitFor(() => expect(auth.updateUser).toHaveBeenCalledWith({ password: 'nova-senha-123!' }))
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'gabriel@clinicasorriso.com.br',
      password: 'senhaantiga1',
    })
  })

  it('senha atual errada mostra erro e não troca', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: new Error('Invalid login credentials') })
    const user = userEvent.setup()
    renderPage()
    await user.type(screen.getByLabelText('Senha atual'), 'errada123')
    await user.type(screen.getByLabelText('Nova senha'), 'nova-senha-123!')
    await user.type(screen.getByLabelText('Confirmar nova senha'), 'nova-senha-123!')
    await user.click(screen.getByRole('button', { name: 'Trocar senha' }))
    expect(await screen.findByText('Senha atual incorreta')).toBeInTheDocument()
    expect(auth.updateUser).not.toHaveBeenCalled()
  })

  it('falha de rede ao trocar senha mostra o aviso e libera o botão', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null })
    auth.updateUser.mockRejectedValue(new TypeError('Failed to fetch'))
    const user = userEvent.setup()
    renderPage()
    await user.type(screen.getByLabelText('Senha atual'), 'senhaantiga1')
    await user.type(screen.getByLabelText('Nova senha'), 'nova-senha-123!')
    await user.type(screen.getByLabelText('Confirmar nova senha'), 'nova-senha-123!')
    await user.click(screen.getByRole('button', { name: 'Trocar senha' }))
    expect(await screen.findByText('Não foi possível trocar a senha')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Trocar senha' })).toBeEnabled()
  })

  it('zona de perigo: apagar projeto desabilitado', () => {
    renderPage()
    expect(screen.getByRole('button', { name: 'Apagar projeto' })).toBeDisabled()
    expect(screen.getByText('em breve')).toBeInTheDocument()
  })
})
