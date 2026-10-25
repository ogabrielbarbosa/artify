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
  picture_url: null,
  profile_status: 'matched',
  profile_candidates: null,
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
  const pending = (o: Partial<NetworkConnection> = {}) =>
    conn({
      platform: 'linkedin',
      account_id: null,
      username: null,
      display_name: 'Gabriel Barbosa',
      picture_url: 'https://media.licdn.com/dms/image/v2/X/p/0/1',
      profile_status: 'searching',
      ...o,
    })
  const candidates = [
    { handle: 'gabriel-dev', name: 'Gabriel Barbosa', headline: 'Criador de IA', location: 'SP', photo: null },
    { handle: 'gabriel-42', name: 'Gabriel Barbosa', headline: 'Engenheiro', location: 'Recife', photo: null },
  ]

  it('nada: só o botão Conectar LinkedIn, sem campo de link', async () => {
    const onConnect = vi.fn()
    render(<NetworkAccountCard {...li} onConnect={onConnect} />)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Conectar LinkedIn' }))
    expect(onConnect).toHaveBeenCalledWith()
    expect(screen.queryByRole('form', { name: 'modo limitado' })).not.toBeInTheDocument()
  })

  it('conectado procurando o perfil: nome do OAuth, "lendo seus posts" e o menu', () => {
    render(<NetworkAccountCard {...li} connection={pending()} />)
    expect(screen.getByText('Gabriel Barbosa')).toBeInTheDocument()
    expect(screen.getByText('Lendo seus posts em instantes')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ações do LinkedIn' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Conectar LinkedIn' })).not.toBeInTheDocument()
  })

  it('"É um destes?": Sou eu manda o handle; colar link manda o link e mostra o erro', async () => {
    const onConfirmProfile = vi.fn(async (a: { handle?: string; profileUrl?: string }) => {
      if (a.profileUrl) throw new Error('cole o link do seu perfil (linkedin.com/in/seu-nome)')
    })
    render(
      <NetworkAccountCard
        {...li}
        connection={pending({ profile_status: 'needs_confirmation', profile_candidates: candidates })}
        onConfirmProfile={onConfirmProfile}
      />,
    )
    expect(screen.getByText('Não achamos seu perfil para ler os posts. É um destes?')).toBeInTheDocument()
    expect(screen.getByText('Engenheiro · Recife')).toBeInTheDocument()
    await userEvent.click(screen.getAllByRole('button', { name: 'Sou eu' })[0]!)
    expect(onConfirmProfile).toHaveBeenCalledWith({ handle: 'gabriel-dev' })
    await userEvent.type(screen.getByLabelText('Link do seu perfil'), 'instagram.com/x')
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(onConfirmProfile).toHaveBeenLastCalledWith({ profileUrl: 'instagram.com/x' })
    expect(await screen.findByText('cole o link do seu perfil (linkedin.com/in/seu-nome)')).toBeInTheDocument()
  })

  it('sem candidatos: só o colar link', () => {
    render(<NetworkAccountCard {...li} connection={pending({ profile_status: 'needs_confirmation', profile_candidates: [] })} />)
    expect(screen.getByText('Não achamos seu perfil para ler os posts. Cole o link dele.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sou eu' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Link do seu perfil')).toBeInTheDocument()
  })

  it('com conta (ligada pelo link antigo): Conectar LinkedIn sem pedir link', async () => {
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
