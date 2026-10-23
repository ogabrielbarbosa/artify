import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({ replace: vi.fn(), params: new URLSearchParams() }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/conectar/redes',
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  useSearchParams: () => nav.params,
}))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/components/ui', async (orig) => ({ ...(await orig<object>()), useToast: () => ({ toast }) }))
const ws = vi.hoisted(() => ({ actingAsAdmin: false }))
vi.mock('@/lib/workspace', () => ({
  useWorkspace: () => ({ companyId: 'c1', companyName: 'Cliente X', actingAsAdmin: ws.actingAsAdmin }),
}))
vi.mock('@/lib/queries/networks', async (orig) => ({
  ...(await orig<object>()),
  useAvailability: () => ({ isPending: false, data: { instagram: true, linkedin: true, media: true } }),
  useNetworks: () => ({ isPending: false, data: { connections: [], ownAccounts: [], scheduled: { instagram: 0, linkedin: 0 } } }),
  useDisconnect: () => ({ mutateAsync: vi.fn() }),
}))

const { NetworksPanel } = await import('../../src/components/networks/NetworksPanel')

describe('NetworksPanel', () => {
  it('volta com erro: toast traduzido e a query some', async () => {
    nav.params = new URLSearchParams('rede=instagram&resultado=erro&motivo=account_mismatch')
    render(<NetworksPanel />)
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        tone: 'error',
        title: 'Não deu para conectar',
        description: 'Você entrou com outra conta. Entre com a conta própria cadastrada em Conexões.',
      }),
    )
    expect(nav.replace).toHaveBeenCalledWith('/conectar/redes')
  })

  it('superadmin atuando vê o aviso do workspace', () => {
    nav.params = new URLSearchParams()
    ws.actingAsAdmin = true
    render(<NetworksPanel />)
    expect(screen.getByText('Você está no workspace de Cliente X')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Conectar Instagram' })).toBeInTheDocument()
  })
})
