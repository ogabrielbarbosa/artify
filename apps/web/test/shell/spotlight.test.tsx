import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Status = { data?: { state: string } }
const state = vi.hoisted(() => ({
  assistant: { data: { state: 'waiting' } } as Status,
  networks: { data: { state: 'ready', instagram: null, linkedin: null } } as { data?: Record<string, unknown> },
  actingAsAdmin: false,
}))
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }))
vi.mock('../../src/lib/queries/oauth', () => ({ useAssistantStatus: () => state.assistant }))
vi.mock('../../src/lib/queries/connections', () => ({ usePlatformConnections: () => state.networks }))
vi.mock('../../src/lib/workspace', () => ({
  useWorkspace: () => ({ userId: 'u-1', companyId: 'c-1', actingAsAdmin: state.actingAsAdmin }),
}))

import { SidebarSpotlight } from '../../src/components/shell/SidebarSpotlight'

const KEY = 'autor:spotlight:c-1'

beforeEach(() => {
  state.assistant = { data: { state: 'waiting' } }
  state.networks = { data: { state: 'ready', instagram: null, linkedin: null } }
  state.actingAsAdmin = false
})
afterEach(() => window.localStorage.clear())

describe('SidebarSpotlight', () => {
  it('sem assistente conectado, convida a conectar a IA e abre o passo a passo', async () => {
    render(<SidebarSpotlight />)
    expect(screen.getByRole('heading', { name: 'Conecte sua IA' })).toBeInTheDocument()
    expect(screen.getByText('Mais 1 passo depois deste')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Conectar/ }))
    expect(await screen.findByRole('dialog', { name: 'Conecte sua IA ao autor.ai' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Ver passo a passo/ })).toHaveAttribute('href', '/conexoes/assistente')
  })

  it('fechar mostra o próximo passo e lembra no navegador', async () => {
    render(<SidebarSpotlight />)
    await userEvent.click(screen.getByRole('button', { name: 'Fechar: Conecte sua IA' }))
    expect(screen.getByRole('heading', { name: 'Conecte suas redes' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Conectar/ })).toHaveAttribute('href', '/conexoes')
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? '{}')).toHaveProperty('assistant')
  })

  it('fechado há mais de 14 dias, volta a aparecer', () => {
    window.localStorage.setItem(KEY, JSON.stringify({ assistant: Date.now() - 15 * 24 * 60 * 60 * 1000 }))
    render(<SidebarSpotlight />)
    expect(screen.getByRole('heading', { name: 'Conecte sua IA' })).toBeInTheDocument()
  })

  it('com tudo conectado não mostra nada', () => {
    state.assistant = { data: { state: 'connected' } }
    state.networks = { data: { state: 'ready', instagram: 'active', linkedin: null } }
    const { container } = render(<SidebarSpotlight />)
    expect(container).toBeEmptyDOMElement()
  })

  it('não aparece para o superadmin dentro de outra company', () => {
    state.actingAsAdmin = true
    const { container } = render(<SidebarSpotlight />)
    expect(container).toBeEmptyDOMElement()
  })
})
