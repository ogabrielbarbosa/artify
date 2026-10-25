import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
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
    // Consulta encadeável qualquer (perfil, jobs do guia de voz): sempre vazia.
    from: () => {
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'in', 'order', 'limit']) q[m] = () => q
      q.maybeSingle = async () => ({ data: null, error: null })
      q.then = (resolve: (r: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve)
      return q
    },
    channel: () => {
      const ch = { on: () => ch, subscribe: () => ch }
      return ch
    },
    removeChannel: async () => {},
  }),
}))
const leaveDeletedCompany = vi.hoisted(() => vi.fn())
vi.mock('../../src/lib/workspace', () => ({
  leaveDeletedCompany,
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
    if (String(input).endsWith('/v1/company') && init?.method === 'DELETE') return ok({ next_company_id: 'c-2' })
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
  it('salvar projeto chama PATCH /v1/company só com o nome', async () => {
    const user = userEvent.setup()
    const { invalidate } = renderPage()
    const project = within(screen.getByRole('region', { name: 'Projeto' }))
    const name = project.getByLabelText('Nome do projeto')
    await user.clear(name)
    await user.type(name, 'Sorriso Prime')
    await user.click(project.getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(calls().some((c) => c.url.endsWith('/v1/company'))).toBe(true))
    const call = calls().find((c) => c.url.endsWith('/v1/company'))!
    expect(call.init?.method).toBe('PATCH')
    expect(JSON.parse(String(call.init?.body))).toEqual({ name: 'Sorriso Prime' })
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['me'] }))
  })

  it('project form no longer has niche', async () => {
    renderPage()
    expect(within(screen.getByRole('region', { name: 'Projeto' })).queryByLabelText('Nicho')).not.toBeInTheDocument()
    const business = within(screen.getByRole('region', { name: 'Meu negócio' }))
    expect(await business.findByLabelText('Nicho')).toHaveValue('Marketing para dentistas')
    expect(business.getByText('O que seu assistente usa para escrever com a sua cara.')).toBeInTheDocument()
  })

  it('nome do projeto vazio mostra erro e não envia', async () => {
    const user = userEvent.setup()
    renderPage()
    const project = within(screen.getByRole('region', { name: 'Projeto' }))
    await user.clear(project.getByLabelText('Nome do projeto'))
    await user.click(project.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Informe o nome do projeto')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('salvar perfil chama PATCH /v1/profile e deixa o e-mail só leitura', async () => {
    const user = userEvent.setup()
    const { invalidate } = renderPage()
    const profile = within(screen.getByRole('region', { name: 'Perfil' }))
    expect(profile.getByLabelText('E-mail')).toBeDisabled()
    const name = profile.getByLabelText('Nome')
    await user.clear(name)
    await user.type(name, 'Gabi B')
    await user.click(profile.getByRole('button', { name: 'Salvar' }))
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

  it('não tem mais o Visual do carrossel (fica no editor de cada carrossel)', async () => {
    renderPage()
    expect(screen.queryByText('Visual do carrossel')).not.toBeInTheDocument()
  })

  it('zona de perigo: apagar projeto pede o nome, chama DELETE /v1/company e sai do projeto', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('button', { name: 'Apagar projeto' }))
    const dialog = await screen.findByRole('alertdialog')
    const confirm = within(dialog).getByRole('button', { name: 'Apagar projeto' })
    expect(confirm).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Digite Clínica Sorriso para confirmar'), 'Clínica Sorriso')
    await user.click(confirm)
    await waitFor(() => expect(leaveDeletedCompany).toHaveBeenCalled())
    expect(calls()).toContainEqual(expect.objectContaining({ url: 'http://api.test/v1/company', init: expect.objectContaining({ method: 'DELETE' }) }))
  })
})
