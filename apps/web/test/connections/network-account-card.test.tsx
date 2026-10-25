import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NetworkAccountCard, type NetworkAccountCardProps } from '../../src/components/connections/NetworkAccountCard'
import type { NetworkConnection } from '../../src/lib/queries/networks'

const conn = (o: Partial<NetworkConnection> = {}): NetworkConnection => ({
  id: 'c1',
  platform: 'instagram',
  account_id: 'a1',
  username: 'ogabarbosa',
  display_name: 'Gabriel Barbosa',
  status: 'active',
  expires_at: '2026-12-22T15:00:00Z',
  last_error: null,
  expiring_soon: false,
  can_publish: true,
  can_read_insights: true,
  can_manage_comments: false,
  connected_by_name: 'Fulano',
  connected_at: '2026-10-23T15:00:00Z',
  ...o,
})
const ig: NetworkAccountCardProps = {
  platform: 'instagram',
  available: true,
  connection: null,
  account: null,
  scheduledCount: 0,
  onConnect: vi.fn(),
  onDisconnect: vi.fn(),
  limitedForm: <form aria-label="modo limitado" />,
}
const li: NetworkAccountCardProps = { ...ig, platform: 'linkedin' }

beforeEach(() => {
  try {
    localStorage.clear()
  } catch {
    /* sem storage */
  }
})

describe('NetworkAccountCard — Instagram', () => {
  it('nada: só Conectar com Instagram, sem modo limitado', async () => {
    const onConnect = vi.fn()
    render(<NetworkAccountCard {...ig} onConnect={onConnect} />)
    await userEvent.click(screen.getByRole('button', { name: 'Conectar com Instagram' }))
    expect(onConnect).toHaveBeenCalledWith()
    expect(screen.queryByRole('form', { name: 'modo limitado' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })

  it('sem chaves no servidor: o campo do @ direto, sem botão de OAuth', () => {
    render(<NetworkAccountCard {...ig} available={false} />)
    expect(screen.getByRole('form', { name: 'modo limitado' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Conectar com Instagram' })).not.toBeInTheDocument()
  })

  it('conta sem conexão: selo Desconectado, a linha da conta e só Conectar com Instagram', () => {
    render(
      <NetworkAccountCard {...ig} account={{ handle: 'ogabarbosa', display_name: 'Gabriel' }}>
        <p>linha da conta</p>
      </NetworkAccountCard>,
    )
    expect(screen.getByText('Desconectado')).toBeInTheDocument()
    expect(screen.getByText('linha da conta')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Conectar com Instagram' })).toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })

  it('conectado: sem selo nem permissões; só o menu ⋮ com a validade e Desconectar', async () => {
    render(<NetworkAccountCard {...ig} account={{ handle: 'ogabarbosa', display_name: 'Gabriel' }} connection={conn()} />)
    expect(screen.queryByText('Oficial')).not.toBeInTheDocument()
    expect(screen.queryByText('Publicar')).not.toBeInTheDocument()
    expect(screen.queryByText('Desconectado')).not.toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'Ações do Instagram' }))
    expect(screen.getByText('Conectado em 23/10 · vale até 22/12')).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Desconectar' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Reconectar' })).not.toBeInTheDocument()
  })

  it('sem permissão de publicar ou perto de vencer: pede desconectar e conectar de novo', () => {
    render(
      <NetworkAccountCard
        {...ig}
        account={{ handle: 'ogabarbosa', display_name: 'Gabriel' }}
        connection={conn({ can_publish: false, expiring_soon: true })}
      />,
    )
    expect(screen.getByText(/Desconecte e conecte de novo/)).toBeInTheDocument()
    expect(screen.getByText('A conexão vence em 22/12')).toBeInTheDocument()
    expect(screen.queryByText(/Reconecte/)).not.toBeInTheDocument()
  })

  it('vencido: o aviso com os agendados e só Conectar', () => {
    render(
      <NetworkAccountCard
        {...ig}
        account={{ handle: 'ogabarbosa', display_name: 'Gabriel' }}
        connection={conn({ status: 'expired' })}
        scheduledCount={2}
      />,
    )
    expect(screen.getByText('A conexão venceu')).toBeInTheDocument()
    expect(screen.getByText(/2 agendado\(s\) vão falhar/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Desconectar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reconectar' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Conectar com Instagram' })).toBeInTheDocument()
  })

  it('desconectar pede confirmação', async () => {
    const onDisconnect = vi.fn()
    render(<NetworkAccountCard {...ig} account={{ handle: 'x', display_name: null }} connection={conn()} onDisconnect={onDisconnect} />)
    await userEvent.click(screen.getByRole('button', { name: 'Ações do Instagram' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Desconectar' }))
    expect(onDisconnect).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Desconectar' }))
    expect(onDisconnect).toHaveBeenCalled()
  })
})

describe('NetworkAccountCard — LinkedIn', () => {
  it('nada: o link do perfil vai junto no Conectar LinkedIn', async () => {
    const onConnect = vi.fn()
    render(<NetworkAccountCard {...li} onConnect={onConnect} />)
    await userEvent.type(screen.getByLabelText('Link do seu perfil'), 'linkedin.com/in/gabriel-b')
    await userEvent.click(screen.getByRole('button', { name: 'Conectar LinkedIn' }))
    expect(onConnect).toHaveBeenCalledWith('linkedin.com/in/gabriel-b')
  })

  it('link vazio: erro no campo, sem ir ao OAuth', async () => {
    const onConnect = vi.fn()
    render(<NetworkAccountCard {...li} onConnect={onConnect} />)
    await userEvent.click(screen.getByRole('button', { name: 'Conectar LinkedIn' }))
    expect(onConnect).not.toHaveBeenCalled()
    expect(screen.getByText('Cole o link do seu perfil (linkedin.com/in/seu-nome)')).toBeInTheDocument()
  })

  it('sem o "só acompanhar pelo link"', () => {
    render(<NetworkAccountCard {...li} />)
    expect(screen.queryByRole('button', { name: /Só acompanhar/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'modo limitado' })).not.toBeInTheDocument()
  })

  it('pelo link: Conectar LinkedIn sem pedir o link de novo', async () => {
    const onConnect = vi.fn()
    render(<NetworkAccountCard {...li} account={{ handle: 'gabriel-b', display_name: 'Gabriel' }} onConnect={onConnect} />)
    expect(screen.queryByLabelText('Link do seu perfil')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Conectar LinkedIn' }))
    expect(onConnect).toHaveBeenCalledWith()
  })

  it('nome do OIDC diferente do perfil coletado: aviso com Ignorar', async () => {
    render(
      <NetworkAccountCard
        {...li}
        account={{ handle: 'fulano', display_name: 'Ana Souza' }}
        connection={conn({ platform: 'linkedin', username: null, display_name: 'Gabriel Barbosa' })}
      />,
    )
    expect(screen.getByText(/O perfil in\/fulano é de Ana Souza, mas você entrou no LinkedIn como Gabriel Barbosa/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ignorar' }))
    expect(screen.queryByText(/Confira o link/)).not.toBeInTheDocument()
  })

  it('mesmo nome: sem aviso', () => {
    render(
      <NetworkAccountCard
        {...li}
        account={{ handle: 'gabriel-b', display_name: 'Gabriel B.' }}
        connection={conn({ platform: 'linkedin', username: null, display_name: 'Gabriel Barbosa' })}
      />,
    )
    expect(screen.queryByText(/Confira o link/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ações do LinkedIn' })).toBeInTheDocument()
  })
})
