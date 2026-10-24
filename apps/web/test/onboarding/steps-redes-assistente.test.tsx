import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => {
  let search = ''
  const listeners = new Set<() => void>()
  return {
    getSearch: () => search,
    setSearch(next: string) {
      search = next
      listeners.forEach((l) => l())
    },
    subscribe(l: () => void) {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    push: vi.fn(),
    replace: vi.fn(),
  }
})
vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react')
  return {
    usePathname: () => '/onboarding',
    useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(nav.subscribe, nav.getSearch)),
  }
})

type Row = Record<string, unknown>
/** Estado do Supabase falso: view de D (linhas ou erro), concessões OAuth e auditoria do MCP. */
const sb = vi.hoisted(() => ({
  connections: [] as Row[],
  connectionsError: null as { code?: string; message: string } | null,
  connectionsCalls: 0,
  grants: [] as Row[],
  audit: [] as Row[],
}))
vi.mock('../../src/lib/supabase-browser', () => {
  function builder(table: string) {
    const b = {
      select: () => b,
      eq: () => b,
      in: () => b,
      order: () => b,
      limit: () => b,
      maybeSingle: async () => ({ data: null, error: null }),
      then: (resolve: (r: unknown) => unknown) => {
        if (table === 'platform_connection_public') {
          sb.connectionsCalls += 1
          return Promise.resolve(
            sb.connectionsError ? { data: null, error: sb.connectionsError } : { data: sb.connections, error: null },
          ).then(resolve)
        }
        if (table === 'mcp_audit_log') return Promise.resolve({ data: sb.audit, error: null }).then(resolve)
        return Promise.resolve({ data: [], error: null }).then(resolve)
      },
    }
    return b
  }
  return {
    getSupabaseBrowser: () => ({
      auth: {
        getSession: async () => ({ data: { session: { access_token: 'tok' } }, error: null }),
        refreshSession: async () => ({ data: { session: null }, error: new Error('no') }),
        signOut: async () => ({ error: null }),
        oauth: { listGrants: async () => ({ data: sb.grants, error: null }) },
      },
      from: builder,
    }),
  }
})

import OnboardingPage from '../../src/app/onboarding/page'
import { setActingCompany } from '../../src/lib/api'

const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

async function api(input: RequestInfo | URL): Promise<Response> {
  if (new URL(String(input)).pathname === '/v1/me')
    return json(200, {
      user: { id: 'u-1', email: 'ana@clinica.com', name: 'Ana', isPlatformAdmin: false },
      company: { id: 'c-1', name: 'Clínica Sorriso', niche: null },
      actingAsAdmin: false,
      companies: [],
      ownAccount: { id: 'a-0', handle: 'clinicasorriso', status: 'active' },
    })
  return json(404, { error: 'not_found' })
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://api.test')
  vi.stubEnv('NEXT_PUBLIC_MCP_URL', 'https://mcp.test/mcp')
  fetchMock.mockImplementation(api)
  vi.stubGlobal('fetch', fetchMock)
  setActingCompany(null)
  sb.connections = []
  sb.connectionsError = null
  sb.connectionsCalls = 0
  sb.grants = []
  sb.audit = []
  nav.push.mockReset()
  nav.replace.mockReset()
  nav.replace.mockImplementation((href: string) => {
    const url = new URL(href, 'http://web.test')
    if (url.pathname === '/onboarding') act(() => nav.setSearch(url.search))
  })
})
afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function renderStep(n: number, heading: string) {
  nav.setSearch(`?passo=${n}`)
  const user = userEvent.setup()
  render(<OnboardingPage />)
  await screen.findByRole('heading', { name: heading })
  return user
}

describe('Passo 5 — Suas redes', () => {
  it('sem a view de D: "em breve", sem botão Conectar', async () => {
    sb.connectionsError = { code: 'PGRST205', message: 'Could not find the table' }
    await renderStep(5, 'Suas redes')
    expect(screen.getByText('PASSO 5 DE 6')).toBeInTheDocument()
    expect(
      await screen.findByText(
        'Em breve: conexão oficial com Instagram e LinkedIn. Por enquanto seguimos pelo perfil que você informou no passo 1.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Conectar/ })).not.toBeInTheDocument()
  })

  it('erro qualquer: alerta e "Tentar de novo" refaz a consulta', async () => {
    sb.connectionsError = { code: '500', message: 'boom' }
    const user = await renderStep(5, 'Suas redes')
    expect(await screen.findByText('Não deu para carregar o status')).toBeInTheDocument()
    const before = sb.connectionsCalls
    sb.connectionsError = null
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(sb.connectionsCalls).toBeGreaterThan(before))
    expect(await screen.findAllByText('Não conectado')).toHaveLength(2)
  })

  it('com a view: Conectado, Reconectar e o link com returnTo', async () => {
    sb.connections = [
      { company_id: 'c-1', platform: 'instagram', status: 'active' },
      { company_id: 'c-1', platform: 'linkedin', status: 'expired' },
    ]
    await renderStep(5, 'Suas redes')
    const ig = await screen.findByRole('listitem', { name: 'Instagram' })
    expect(ig).toHaveTextContent('Conectado')
    expect(screen.getByRole('listitem', { name: 'LinkedIn' })).toHaveTextContent('Reconectar')
    for (const link of screen.getAllByRole('link', { name: /Conectar|Reconectar/ }))
      expect(link).toHaveAttribute('href', '/conectar/redes?returnTo=%2Fonboarding%3Fpasso%3D5')
  })

  it('duas linhas da mesma rede, uma active: Conectado', async () => {
    sb.connections = [
      { company_id: 'c-1', platform: 'instagram', status: 'revoked' },
      { company_id: 'c-1', platform: 'instagram', status: 'active' },
    ]
    await renderStep(5, 'Suas redes')
    expect(await screen.findByRole('listitem', { name: 'Instagram' })).toHaveTextContent('Conectado')
    expect(screen.getByRole('listitem', { name: 'LinkedIn' })).toHaveTextContent('Não conectado')
  })

  it('Pular e Continuar levam ao passo 6', async () => {
    sb.connectionsError = { code: 'PGRST205', message: 'x' }
    const user = await renderStep(5, 'Suas redes')
    await user.click(screen.getByRole('button', { name: 'Pular esta etapa' }))
    expect(nav.replace).toHaveBeenCalledWith('/onboarding?passo=6')
    await screen.findByRole('heading', { name: 'Seu assistente' })
    await user.click(screen.getByRole('button', { name: 'Voltar' }))
    await screen.findByRole('heading', { name: 'Suas redes' })
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await screen.findByRole('heading', { name: 'Seu assistente' })
  })
})

describe('Passo 6 — Seu assistente', () => {
  it('sem concessão: esperando, com a URL do MCP e o passo a passo', async () => {
    await renderStep(6, 'Seu assistente')
    expect(screen.getByText('PASSO 6 DE 6')).toBeInTheDocument()
    expect(await screen.findByText('Esperando a conexão. Siga o passo a passo acima.')).toBeInTheDocument()
    expect(screen.getByText('https://mcp.test/mcp')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'ChatGPT' })).toBeInTheDocument()
  })

  it('concessão sem chamada: autorizado', async () => {
    sb.grants = [{ client: { id: 'cl-1', name: 'Claude' }, granted_at: '2026-10-23T17:00:00Z', scopes: [] }]
    await renderStep(6, 'Seu assistente')
    expect(
      await screen.findByText("Autorizado. Agora peça ao assistente: 'chame get_workspace do autor.ai'."),
    ).toBeInTheDocument()
  })

  it('primeira chamada na auditoria: conectado com o horário de São Paulo; Concluir vai para a home', async () => {
    sb.grants = [{ client: { id: 'cl-1', name: 'Claude' }, granted_at: '2026-10-23T17:00:00Z', scopes: [] }]
    sb.audit = [{ created_at: '2026-10-23T17:32:00Z' }]
    const user = await renderStep(6, 'Seu assistente')
    expect(await screen.findByText('Conectado: primeira chamada recebida às 14:32.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Concluir' }))
    expect(nav.push).toHaveBeenCalledWith('/')
  })

  it('?passo=9 cai no 6', async () => {
    await renderStep(9, 'Seu assistente')
  })

  it('?passo=8 antigo cai no 6 (Seu assistente)', async () => {
    await renderStep(8, 'Seu assistente')
    expect(screen.getByText('PASSO 6 DE 6')).toBeInTheDocument()
  })
})
