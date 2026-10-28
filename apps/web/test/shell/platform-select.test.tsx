import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({ pathname: '/dashboard', search: '', push: vi.fn(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
}))

const accounts = vi.hoisted(() => ({ data: undefined as unknown }))
vi.mock('../../src/lib/queries/connections', () => ({ useAccounts: () => ({ data: accounts.data }) }))
vi.mock('../../src/lib/workspace', () => ({ useWorkspace: () => ({ companyId: 'c-1' }) }))

import { PlatformSelect } from '../../src/components/shell/PlatformSelect'

const acc = (platform: string, kind = 'own') => ({ id: `${platform}-${kind}`, platform, kind })

beforeEach(() => {
  nav.pathname = '/dashboard'
  nav.search = ''
  nav.push.mockReset()
  nav.replace.mockReset()
})

describe('PlatformSelect', () => {
  it('com uma rede só não renderiza', () => {
    accounts.data = [acc('instagram'), acc('instagram', 'rival')]
    const { container } = render(<PlatformSelect />)
    expect(container).toBeEmptyDOMElement()
  })

  it('referência não conta como rede', () => {
    accounts.data = [acc('instagram'), acc('linkedin', 'reference')]
    const { container } = render(<PlatformSelect />)
    expect(container).toBeEmptyDOMElement()
  })

  it('com duas redes mostra Todas · Instagram · LinkedIn e preserva os outros parâmetros', async () => {
    accounts.data = [acc('instagram'), acc('linkedin', 'rival')]
    nav.pathname = '/biblioteca'
    nav.search = 'periodo=30d'
    const user = userEvent.setup()
    render(<PlatformSelect />)
    const group = screen.getByRole('radiogroup', { name: 'Rede' })
    expect(Array.from(group.querySelectorAll('button')).map((b) => b.textContent)).toEqual(['Todas', 'Instagram', 'LinkedIn'])
    expect(screen.getByRole('radio', { name: 'Todas' })).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'LinkedIn' }))
    expect(nav.push).toHaveBeenCalledWith('/biblioteca?rede=linkedin&periodo=30d')
  })

  it('voltar para Todas remove o parâmetro', async () => {
    accounts.data = [acc('instagram'), acc('linkedin')]
    nav.search = 'rede=linkedin&periodo=30d'
    const user = userEvent.setup()
    render(<PlatformSelect />)
    expect(screen.getByRole('radio', { name: 'LinkedIn' })).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'Todas' }))
    expect(nav.push).toHaveBeenCalledWith('/dashboard?periodo=30d')
  })
})
