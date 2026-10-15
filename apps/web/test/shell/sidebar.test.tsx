import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Workspace } from '../../src/lib/workspace'

const nav = vi.hoisted(() => ({ pathname: '/', push: vi.fn(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
}))
vi.mock('../../src/lib/supabase-browser', () => ({
  getSupabaseBrowser: () => ({ auth: { signOut: vi.fn().mockResolvedValue({ error: null }) } }),
}))

const ws = vi.hoisted(() => ({ current: null as unknown as Workspace }))
vi.mock('../../src/lib/workspace', () => ({ useWorkspace: () => ws.current }))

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
}

beforeEach(() => {
  nav.pathname = '/'
  ws.current = base
})

describe('AppSidebar', () => {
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
    expect(screen.getByRole('link', { name: 'Biblioteca' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current')
  })

  it('sidebar leva a /conectar', () => {
    render(<AppSidebar />)
    expect(screen.getByRole('link', { name: 'Conectar assistente' })).toHaveAttribute('href', '/conectar')
    expect(screen.queryByText('Em breve')).not.toBeInTheDocument()
  })

  it('marca Conectar assistente na rota /conectar', () => {
    nav.pathname = '/conectar'
    render(<AppSidebar />)
    expect(screen.getByRole('link', { name: 'Conectar assistente' })).toHaveAttribute('aria-current', 'page')
  })

  it('rodapé mostra nome e projeto; como admin, "(admin)"', () => {
    ws.current = { ...base, isPlatformAdmin: true, actingAsAdmin: true, companyName: 'Café Moinho' }
    render(<AppSidebar />)
    expect(screen.getByText('Gabriel Barbosa')).toBeInTheDocument()
    expect(screen.getByText('Café Moinho (admin)')).toBeInTheDocument()
  })
})
