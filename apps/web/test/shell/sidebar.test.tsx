import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Workspace } from '../../src/lib/workspace'

const nav = vi.hoisted(() => ({ pathname: '/dashboard', search: '', push: vi.fn(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
}))
vi.mock('../../src/lib/supabase-browser', () => ({
  getSupabaseBrowser: () => ({ auth: { signOut: vi.fn().mockResolvedValue({ error: null }) } }),
}))

const ws = vi.hoisted(() => ({ current: null as unknown as Workspace }))
vi.mock('../../src/lib/workspace', () => ({ useWorkspace: () => ws.current }))
// O convite da barra lateral tem teste próprio (spotlight.test.tsx); aqui só a navegação.
vi.mock('../../src/components/shell/SidebarSpotlight', () => ({ SidebarSpotlight: () => null }))

import { AppSidebar } from '../../src/components/shell/AppSidebar'

const base: Workspace = {
  userId: 'u-1',
  email: 'gabriel@clinicasorriso.com.br',
  name: 'Gabriel Barbosa',
  isPlatformAdmin: false,
  companyId: 'c-1',
  companyName: 'Clínica Sorriso',
  niche: null,
  actingAsAdmin: false,
  ownAccount: { id: 'a-1', handle: 'clinicasorriso', status: 'active' },
  hasConnection: false,
}

beforeEach(() => {
  nav.pathname = '/dashboard'
  nav.search = ''
  ws.current = base
})

describe('AppSidebar', () => {
  it('os links principais carregam ?rede= e os do rodapé não', () => {
    nav.search = 'rede=linkedin'
    render(<AppSidebar />)
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard?rede=linkedin')
    expect(screen.getByRole('link', { name: 'Meus posts' })).toHaveAttribute('href', '/biblioteca?rede=linkedin')
    expect(screen.getByRole('link', { name: 'Base de conhecimento' })).toHaveAttribute('href', '/base?rede=linkedin')
    expect(screen.getByRole('link', { name: 'Pipeline' })).toHaveAttribute('href', '/pipeline?rede=linkedin')
    expect(screen.getByRole('link', { name: 'Configurações' })).toHaveAttribute('href', '/configuracoes')
  })

  it('não tem mais a tela Carrosséis: o editor abre pelo card da pipeline', () => {
    render(<AppSidebar />)
    expect(screen.queryByRole('link', { name: 'Carrosséis' })).not.toBeInTheDocument()
  })

  it('sidebar esconde Admin para quem não é superadmin', () => {
    render(<AppSidebar />)
    expect(screen.getByRole('link', { name: 'Dashboard' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Configurações' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument()
  })

  it('mostra Admin para superadmin', () => {
    ws.current = { ...base, isPlatformAdmin: true }
    render(<AppSidebar />)
    expect(screen.getByRole('link', { name: 'Admin' })).toHaveAttribute('href', '/admin')
  })

  it('marca o item da rota atual (inclusive subrotas)', () => {
    nav.pathname = '/biblioteca/post/123'
    render(<AppSidebar />)
    expect(screen.getByRole('link', { name: 'Meus posts' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current')
  })

  // F — o assistente virou aba de Conexões: sem CTA próprio na sidebar.
  it('não tem mais o CTA Conectar assistente; Conexões fica ativa nas abas', () => {
    nav.pathname = '/conexoes/assistente'
    render(<AppSidebar />)
    expect(screen.queryByRole('link', { name: 'Conectar assistente' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Conexões' })).toHaveAttribute('aria-current', 'page')
  })

  it('rodapé mostra nome e projeto; como admin, "(admin)"', () => {
    ws.current = { ...base, isPlatformAdmin: true, actingAsAdmin: true, companyName: 'Café Moinho' }
    render(<AppSidebar />)
    expect(screen.getByText('Gabriel Barbosa')).toBeInTheDocument()
    expect(screen.getByText('Café Moinho (admin)')).toBeInTheDocument()
  })
})
