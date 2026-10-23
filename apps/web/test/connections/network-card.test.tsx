import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { NetworkCard, type NetworkCardProps } from '../../src/components/networks/NetworkCard'
import type { NetworkConnection } from '../../src/lib/queries/networks'

const conn = (o: Partial<NetworkConnection> = {}): NetworkConnection => ({
  id: 'c1',
  platform: 'instagram',
  account_id: 'a1',
  username: 'ogabarbosa',
  display_name: 'Gabriel',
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
const base: NetworkCardProps = {
  platform: 'instagram',
  available: true,
  connection: null,
  ownAccount: { handle: 'ogabarbosa', display_name: 'Gabriel' },
  scheduledCount: 0,
  onConnect: vi.fn(),
  onDisconnect: vi.fn(),
}

describe('NetworkCard', () => {
  it('indisponível', () => {
    render(<NetworkCard {...base} available={false} />)
    expect(screen.getByText('Conexão com o Instagram indisponível neste ambiente')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('LinkedIn sem conta própria aponta para Conexões', () => {
    render(<NetworkCard {...base} platform="linkedin" ownAccount={null} />)
    expect(screen.getByRole('link', { name: 'Conexões' })).toHaveAttribute('href', '/conexoes')
  })

  it('não conectado mostra Conectar', async () => {
    const onConnect = vi.fn()
    render(<NetworkCard {...base} onConnect={onConnect} />)
    await userEvent.click(screen.getByRole('button', { name: 'Conectar Instagram' }))
    expect(onConnect).toHaveBeenCalled()
  })

  it('conectado mostra @, quem conectou, validade e permissões', () => {
    render(<NetworkCard {...base} connection={conn()} />)
    expect(screen.getByText('@ogabarbosa')).toBeInTheDocument()
    expect(screen.getByText('Conectado por Fulano em 23/10 · Vale até 22/12')).toBeInTheDocument()
    expect(screen.getByText('Publicar').querySelector('svg')).toHaveAttribute('aria-label', 'sim')
    expect(screen.getByText('Comentários').querySelector('svg')).toHaveAttribute('aria-label', 'não')
    expect(screen.getByRole('button', { name: 'Reconectar' })).toBeInTheDocument()
  })

  it('vence em breve', () => {
    render(<NetworkCard {...base} connection={conn({ expiring_soon: true })} />)
    expect(screen.getByText('Reconecte até 22/12 para não perder os agendamentos')).toBeInTheDocument()
  })

  it('vencido com agendados', () => {
    render(<NetworkCard {...base} scheduledCount={3} connection={conn({ status: 'expired', last_error: 'instagram 400 auth 190' })} />)
    expect(screen.getByText('A conexão venceu')).toBeInTheDocument()
    expect(screen.getByText(/3 agendado\(s\) vão falhar/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Desconectar' })).not.toBeInTheDocument()
  })

  it('sem permissão de publicar avisa', () => {
    render(<NetworkCard {...base} connection={conn({ can_publish: false })} />)
    expect(screen.getByText('Você desmarcou a permissão de publicar')).toBeInTheDocument()
  })

  it('desconectar pede confirmação com o aviso', async () => {
    const onDisconnect = vi.fn()
    render(<NetworkCard {...base} scheduledCount={2} connection={conn()} onDisconnect={onDisconnect} />)
    await userEvent.click(screen.getByRole('button', { name: 'Desconectar' }))
    expect(screen.getByText(/2 card\(s\) agendado\(s\) no Instagram vão falhar no horário/)).toBeInTheDocument()
    expect(screen.getByText(/Configurações → Apps e sites/)).toBeInTheDocument()
    const buttons = screen.getAllByRole('button', { name: 'Desconectar' })
    await userEvent.click(buttons[buttons.length - 1]!)
    expect(onDisconnect).toHaveBeenCalled()
  })
})
