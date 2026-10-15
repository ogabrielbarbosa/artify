import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  isPlatformAdmin: true,
  enterCompany: vi.fn(),
  push: vi.fn(),
  companies: [] as Record<string, unknown>[],
  log: [] as Record<string, unknown>[],
  rpcError: null as { code: string } | null,
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: h.push, replace: vi.fn() }),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
vi.mock('../../src/lib/workspace', () => ({
  useWorkspace: () => ({
    userId: 'u-1',
    email: 'gabriel@liderhub.ai',
    name: 'Gabriel',
    isPlatformAdmin: h.isPlatformAdmin,
    companyId: 'c-own',
    companyName: 'Liderhub',
    niche: null,
    actingAsAdmin: false,
    ownAccount: null,
  }),
  enterCompany: h.enterCompany,
}))
vi.mock('../../src/lib/supabase-browser', () => ({
  getSupabaseBrowser: () => ({
    rpc: async (fn: string) =>
      fn === 'admin_companies'
        ? { data: h.rpcError ? null : h.companies, error: h.rpcError }
        : { data: null, error: { code: 'x' } },
    from: (table: string) => {
      const b = {
        select: () => b,
        order: () => b,
        limit: async () => ({ data: table === 'admin_access_log' ? h.log : [], error: null }),
      }
      return b
    },
  }),
}))

import AdminPage from '../../src/app/(app)/admin/page'
import { ToastProvider } from '../../src/components/ui'

const company = (over: Record<string, unknown>) => ({
  company_id: 'c-1',
  name: 'Clínica Sorriso',
  owner_email: 'gabriel@clinicasorriso.com.br',
  created_at: '2026-10-02T12:00:00Z',
  own_handle: 'clinicasorriso',
  own_status: 'active',
  rivals: 3,
  posts: 174,
  last_job_at: '2026-10-15T10:00:00Z',
  owner_last_sign_in_at: '2026-10-15T09:00:00Z',
  ...over,
})

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <AdminPage />
      </ToastProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  h.isPlatformAdmin = true
  h.rpcError = null
  h.companies = [
    company({}),
    company({
      company_id: 'c-2',
      name: 'Café Moinho',
      owner_email: 'contato@cafemoinho.com',
      own_handle: null,
      own_status: null,
      rivals: 0,
      posts: 0,
      last_job_at: null,
      owner_last_sign_in_at: null,
    }),
  ]
  h.log = [
    {
      id: 'l-1',
      action: 'POST /v1/admin/enter',
      created_at: '2026-10-14T13:12:00Z',
      company: { name: 'Clínica Sorriso' },
      admin: { email: 'gabriel@liderhub.ai' },
    },
  ]
})
afterEach(() => vi.clearAllMocks())

describe('Admin', () => {
  it('usuário comum em /admin recebe 404', () => {
    h.isPlatformAdmin = false
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => renderPage()).toThrow('NEXT_NOT_FOUND')
  })

  it('lista as companies e o log de acessos', async () => {
    renderPage()
    expect(await screen.findByText('Clínica Sorriso', { selector: 'td p' })).toBeInTheDocument()
    expect(screen.getByText('@clinicasorriso')).toBeInTheDocument()
    expect(screen.getByText('Sem conta própria')).toBeInTheDocument()
    expect(await screen.findByText('Entrou como admin')).toBeInTheDocument()
  })

  it('admin: Entrar como chama enterCompany e vai para o Dashboard', async () => {
    const user = userEvent.setup()
    renderPage()
    const row = (await screen.findByText('Café Moinho', { selector: 'td p' })).closest('tr')!
    await user.click(within(row).getByRole('button', { name: /Entrar como/ }))
    expect(h.enterCompany).toHaveBeenCalledWith('c-2')
  })

  it('admin: busca filtra por e-mail do dono', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Café Moinho', { selector: 'td p' })
    await user.type(screen.getByPlaceholderText('Buscar por nome ou e-mail'), 'cafemoinho')
    expect(screen.queryByText('Clínica Sorriso', { selector: 'td p' })).not.toBeInTheDocument()
    expect(screen.getByText('Café Moinho', { selector: 'td p' })).toBeInTheDocument()
  })

  it('sem companies mostra "Nenhum cliente ainda"', async () => {
    h.companies = []
    renderPage()
    expect(await screen.findByText('Nenhum cliente ainda')).toBeInTheDocument()
  })
})
