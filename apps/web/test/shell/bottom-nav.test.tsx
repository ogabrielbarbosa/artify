import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Workspace } from '../../src/lib/workspace'

const nav = vi.hoisted(() => ({ pathname: '/dashboard', search: '' }))
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
}))
vi.mock('../../src/lib/supabase-browser', () => ({
  getSupabaseBrowser: () => ({ auth: { signOut: vi.fn().mockResolvedValue({ error: null }) } }),
}))
const ws = vi.hoisted(() => ({ current: null as unknown as Workspace }))
vi.mock('../../src/lib/workspace', () => ({ useWorkspace: () => ws.current }))

import { BottomNav, hidesBottomNav } from '../../src/components/shell/BottomNav'

beforeEach(() => {
  nav.pathname = '/dashboard'
  nav.search = ''
})

describe('BottomNav', () => {
  it('tem os 4 itens principais e marca o da rota (subrotas incluídas)', () => {
    nav.pathname = '/pipeline'
    render(<BottomNav />)
    const nav_ = screen.getByRole('navigation', { name: 'Principal' })
    expect(nav_.querySelectorAll('a')).toHaveLength(4)
    expect(screen.getByRole('link', { name: 'Pipeline' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current')
  })

  it('Conexões fica ativa nas abas de Conexões', () => {
    nav.pathname = '/conexoes/coletas/abc'
    render(<BottomNav />)
    expect(screen.getByRole('link', { name: 'Conexões' })).toHaveAttribute('aria-current', 'page')
  })

  it('preserva o filtro de rede', () => {
    nav.search = 'rede=linkedin'
    render(<BottomNav />)
    expect(screen.getByRole('link', { name: 'Biblioteca' })).toHaveAttribute('href', '/biblioteca?rede=linkedin')
  })

  it('some no editor de carrossel (ele tem a barra dele)', () => {
    expect(hidesBottomNav('/carrosseis/123')).toBe(true)
    expect(hidesBottomNav('/pipeline')).toBe(false)
    expect(hidesBottomNav('/')).toBe(false)
  })
})
