import { EMPTY_BUSINESS_PROFILE } from '@repo/core/business-profile'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
const sb = vi.hoisted(() => ({
  profile: null as Row | null,
  connections: [] as Row[],
  connectionsError: null as { code?: string; message: string } | null,
  grants: [] as Row[],
  audit: [] as Row[],
  actingAsAdmin: false,
  listGrants: 0,
  audits: 0,
}))
vi.mock('../../src/lib/supabase-browser', () => {
  function builder(table: string) {
    const b = {
      select: () => b,
      eq: () => b,
      in: () => b,
      order: () => b,
      limit: () => b,
      maybeSingle: async () => ({ data: table === 'business_profile' ? sb.profile : null, error: null }),
      then: (resolve: (r: unknown) => unknown) => {
        if (table === 'platform_connection_public')
          return Promise.resolve(
            sb.connectionsError ? { data: null, error: sb.connectionsError } : { data: sb.connections, error: null },
          ).then(resolve)
        if (table === 'mcp_audit_log') {
          sb.audits += 1
          return Promise.resolve({ data: sb.audit, error: null }).then(resolve)
        }
        return Promise.resolve({ data: [], error: null }).then(resolve)
      },
    }
    return b
  }
  return {
    getSupabaseBrowser: () => ({
      auth: { oauth: { listGrants: async () => ((sb.listGrants += 1), { data: sb.grants, error: null }) } },
      from: builder,
    }),
  }
})
vi.mock('../../src/lib/workspace', () => ({
  useWorkspace: () => ({
    userId: 'u-1',
    email: 'g@x.dev',
    name: 'Gabriel',
    isPlatformAdmin: sb.actingAsAdmin,
    companyId: 'c-1',
    companyName: 'Clínica',
    niche: null,
    actingAsAdmin: sb.actingAsAdmin,
    ownAccount: null,
  }),
}))

import { SetupChecklist } from '../../src/components/home/SetupChecklist'

const KEY = 'autor:setup-checklist:c-1'
const filled = { ...EMPTY_BUSINESS_PROFILE, what_you_do: 'Ajudo dentistas', audience: 'Dentistas' }

function renderChecklist() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <SetupChecklist />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  sb.profile = null
  sb.connections = []
  sb.connectionsError = null
  sb.grants = []
  sb.audit = []
  sb.actingAsAdmin = false
  sb.listGrants = 0
  sb.audits = 0
  localStorage.clear()
})
afterEach(() => vi.restoreAllMocks())

describe('SetupChecklist', () => {
  it('três itens com os links de cada passo; feito aparece marcado', async () => {
    sb.profile = filled
    renderChecklist()
    const business = await screen.findByRole('link', { name: /Perfil de negócio/ })
    expect(business).toHaveAttribute('href', '/configuracoes#meu-negocio')
    expect(business).toHaveAttribute('data-done', 'true')
    const assistant = await screen.findByRole('link', { name: /Assistente/ })
    expect(assistant).toHaveAttribute('href', '/onboarding?passo=8')
    expect(assistant).toHaveAttribute('data-done', 'false')
    const networks = await screen.findByRole('link', { name: /Redes/ })
    expect(networks).toHaveAttribute('href', '/onboarding?passo=7')
    expect(networks).toHaveAttribute('data-done', 'false')
  })

  it('tudo feito: não aparece', async () => {
    sb.profile = filled
    sb.audit = [{ created_at: '2026-10-23T17:32:00Z' }]
    sb.connections = [{ company_id: 'c-1', platform: 'instagram', status: 'active' }]
    const { container } = renderChecklist()
    await new Promise((r) => setTimeout(r, 50))
    expect(container).toBeEmptyDOMElement()
  })

  it('sem a view de D ou com erro nela: o item de redes some', async () => {
    sb.connectionsError = { code: 'PGRST205', message: 'x' }
    const { unmount } = renderChecklist()
    expect(await screen.findByRole('link', { name: /Assistente/ })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('link', { name: /Redes/ })).not.toBeInTheDocument())
    unmount()
    sb.connectionsError = { code: '500', message: 'boom' }
    renderChecklist()
    expect(await screen.findByRole('link', { name: /Assistente/ })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('link', { name: /Redes/ })).not.toBeInTheDocument())
  })

  it('Fechar lembra por company; localStorage quebrado não derruba', async () => {
    const user = userEvent.setup()
    const { unmount } = renderChecklist()
    await user.click(await screen.findByRole('button', { name: 'Fechar' }))
    expect(localStorage.getItem(KEY)).toBe('1')
    expect(screen.queryByRole('link', { name: /Assistente/ })).not.toBeInTheDocument()
    unmount()
    const again = renderChecklist()
    await new Promise((r) => setTimeout(r, 50))
    expect(again.container).toBeEmptyDOMElement()
    again.unmount()

    localStorage.clear()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    renderChecklist()
    await user.click(await screen.findByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('link', { name: /Assistente/ })).not.toBeInTheDocument()
  })

  it('superadmin dentro de outra company: não aparece', async () => {
    sb.actingAsAdmin = true
    const { container } = renderChecklist()
    await new Promise((r) => setTimeout(r, 50))
    expect(container).toBeEmptyDOMElement()
  })

  it('escondido (superadmin ou fechado): não consulta o Auth nem a auditoria', async () => {
    sb.actingAsAdmin = true
    const first = renderChecklist()
    await new Promise((r) => setTimeout(r, 50))
    expect(sb.listGrants + sb.audits).toBe(0)
    first.unmount()
    sb.actingAsAdmin = false
    localStorage.setItem(KEY, '1')
    renderChecklist()
    await new Promise((r) => setTimeout(r, 50))
    expect(sb.listGrants + sb.audits).toBe(0)
  })
})

