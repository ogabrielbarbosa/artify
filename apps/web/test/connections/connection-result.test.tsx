import { render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({ replace: vi.fn(), params: new URLSearchParams() }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/conexoes',
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  useSearchParams: () => nav.params,
}))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/components/ui', async (orig) => ({ ...(await orig<object>()), useToast: () => ({ toast }) }))

const { useConnectionResult } = await import('../../src/components/connections/useConnectionResult')
function Probe() {
  useConnectionResult()
  return null
}

// F — a volta do OAuth em Minhas redes e no onboarding.
describe('useConnectionResult', () => {
  beforeEach(() => {
    nav.replace.mockReset()
    toast.mockReset()
  })

  it('erro: toast traduzido e tira rede/resultado/motivo, mantendo o returnTo', async () => {
    nav.params = new URLSearchParams('returnTo=%2Fonboarding%3Fpasso%3D1&rede=instagram&resultado=erro&motivo=account_mismatch')
    render(<Probe />)
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        tone: 'error',
        title: 'Não deu para conectar',
        description: 'Você entrou com outra conta. Entre com a conta própria que está em Minhas redes ou use Trocar @.',
      }),
    )
    expect(nav.replace).toHaveBeenCalledWith('/conexoes?returnTo=%2Fonboarding%3Fpasso%3D1')
  })

  it('account_exists: o perfil já está em Inspiração', async () => {
    nav.params = new URLSearchParams('rede=linkedin&resultado=erro&motivo=account_exists')
    render(<Probe />)
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Esse perfil já está em Inspiração; remova de lá antes de conectar como seu.' }),
      ),
    )
  })

  it('ok: toast de sucesso; sem resultado não faz nada', async () => {
    nav.params = new URLSearchParams('rede=linkedin&resultado=ok')
    render(<Probe />)
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ tone: 'success', title: 'LinkedIn conectado' }))
    expect(nav.replace).toHaveBeenCalledWith('/conexoes')
    toast.mockReset()
    nav.params = new URLSearchParams()
    render(<Probe />)
    expect(toast).not.toHaveBeenCalled()
  })
})
