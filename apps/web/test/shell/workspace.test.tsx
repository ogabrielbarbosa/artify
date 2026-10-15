import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
}))
vi.mock('../../src/lib/supabase-browser', () => ({
  getSupabaseBrowser: () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'tok' } }, error: null }),
      refreshSession: async () => ({ data: { session: null }, error: new Error('no') }),
    },
  }),
}))

import { SuperadminBanner } from '../../src/components/shell/SuperadminBanner'
import { apiFetch, setActingCompany } from '../../src/lib/api'
import { enterCompany, useWorkspace, WorkspaceProvider } from '../../src/lib/workspace'

const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function me(over: { companyId?: string; companyName?: string; actingAsAdmin?: boolean } = {}) {
  return {
    user: { id: 'u-1', email: 'gabriel@liderhub.ai', name: 'Gabriel', isPlatformAdmin: true },
    company: { id: over.companyId ?? 'c-own', name: over.companyName ?? 'Minha Company', niche: null },
    actingAsAdmin: over.actingAsAdmin ?? false,
    companies: [{ id: 'c-own', name: 'Minha Company', role: 'owner' }],
    ownAccount: { id: 'a-1', handle: 'cafe.moinho', status: 'active' },
  }
}

function companyHeaderOf(call: number): string | null {
  return new Headers(fetchMock.mock.calls[call]![1]!.headers).get('x-company-id')
}
function pathOf(call: number): string {
  return String(fetchMock.mock.calls[call]![0])
}

function setCookie(value: string | null) {
  document.cookie =
    value === null ? 'acting_company_id=; path=/; max-age=0' : `acting_company_id=${value}; path=/`
}

function Probe() {
  const ws = useWorkspace()
  return (
    <div>
      <p>company: {ws.companyName}</p>
      <button type="button" onClick={() => void apiFetch('/v1/accounts')}>
        chamar api
      </button>
    </div>
  )
}

function renderWithProviders(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <WorkspaceProvider>{children}</WorkspaceProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://api.test')
  vi.stubGlobal('fetch', fetchMock)
  setActingCompany(null)
})

afterEach(() => {
  setCookie(null)
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  nav.push.mockReset()
})

describe('WorkspaceProvider', () => {
  it('useWorkspace usa x-company-id do cookie em toda chamada à api', async () => {
    setCookie('c-cafe')
    fetchMock.mockImplementation(async (input) =>
      String(input).endsWith('/v1/me')
        ? json(200, me({ companyId: 'c-cafe', companyName: 'Café Moinho', actingAsAdmin: true }))
        : json(200, []),
    )

    renderWithProviders(<Probe />)

    expect(await screen.findByText('company: Café Moinho')).toBeInTheDocument()
    expect(pathOf(0)).toBe('http://api.test/v1/me')
    expect(companyHeaderOf(0)).toBe('c-cafe')

    await userEvent.click(screen.getByRole('button', { name: 'chamar api' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(pathOf(1)).toBe('http://api.test/v1/accounts')
    expect(companyHeaderOf(1)).toBe('c-cafe')
  })

  it('sem cookie não manda x-company-id', async () => {
    fetchMock.mockResolvedValue(json(200, me()))
    renderWithProviders(<Probe />)
    expect(await screen.findByText('company: Minha Company')).toBeInTheDocument()
    expect(companyHeaderOf(0)).toBeNull()
  })

  it('cookie de company sem acesso (403) é descartado e volta para a própria company', async () => {
    setCookie('c-alheia')
    fetchMock.mockImplementation(async (_input, init) =>
      new Headers(init?.headers).get('x-company-id') ? json(403, { error: 'forbidden' }) : json(200, me()),
    )
    renderWithProviders(<Probe />)
    expect(await screen.findByText('company: Minha Company')).toBeInTheDocument()
    expect(document.cookie).not.toContain('acting_company_id=c-alheia')
  })

  it('enterCompany chama /v1/admin/enter com x-company-id, grava o cookie e vai para /', async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const company = new Headers(init?.headers).get('x-company-id')
      if (String(input).endsWith('/v1/admin/enter')) return json(200, { companyId: company, actingAsAdmin: true })
      return json(200, company ? me({ companyId: company, companyName: 'Café Moinho', actingAsAdmin: true }) : me())
    })
    renderWithProviders(<Probe />)
    expect(await screen.findByText('company: Minha Company')).toBeInTheDocument()

    await enterCompany('c-cafe')

    const enterCall = fetchMock.mock.calls.findIndex(([input]) => String(input).endsWith('/v1/admin/enter'))
    expect(fetchMock.mock.calls[enterCall]![1]!.method).toBe('POST')
    expect(companyHeaderOf(enterCall)).toBe('c-cafe')
    expect(document.cookie).toContain('acting_company_id=c-cafe')
    expect(nav.push).toHaveBeenCalledWith('/')
    expect(await screen.findByText('company: Café Moinho')).toBeInTheDocument()
  })
})

describe('SuperadminBanner', () => {
  it('banner de superadmin aparece com actingAsAdmin e Sair limpa o cookie', async () => {
    setCookie('c-cafe')
    fetchMock.mockImplementation(async (_input, init) =>
      new Headers(init?.headers).get('x-company-id')
        ? json(200, me({ companyId: 'c-cafe', companyName: 'Café Moinho', actingAsAdmin: true }))
        : json(200, me()),
    )
    renderWithProviders(<SuperadminBanner />)

    const banner = await screen.findByRole('region', { name: 'Modo superadmin' })
    expect(banner).toHaveTextContent('Você está vendo Café Moinho como admin')

    await userEvent.click(screen.getByRole('button', { name: 'Sair' }))

    expect(document.cookie).not.toContain('acting_company_id')
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Modo superadmin' })).not.toBeInTheDocument())
    // Depois de sair, as chamadas voltam sem x-company-id.
    expect(companyHeaderOf(fetchMock.mock.calls.length - 1)).toBeNull()
  })

  it('não aparece na própria company', async () => {
    fetchMock.mockResolvedValue(json(200, me()))
    renderWithProviders(
      <>
        <SuperadminBanner />
        <Probe />
      </>,
    )
    expect(await screen.findByText('company: Minha Company')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Modo superadmin' })).not.toBeInTheDocument()
  })
})
