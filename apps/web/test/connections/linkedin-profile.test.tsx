import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { LinkedInProfile } from '@/components/connections/LinkedInProfile'
import type { AccountListItem } from '@/lib/queries/connections'

const exp = (n: number) => ({
  position: `Cargo ${n}`,
  companyName: `Empresa ${n}`,
  duration: `${n} anos`,
  startDate: `jan 20${10 + n}`,
  endDate: n === 1 ? 'Present' : `dez 20${10 + n}`,
  description: n === 2 ? 'Cuidei da equipe.' : null,
})

function linkedin(over: Partial<AccountListItem> = {}): AccountListItem {
  return {
    id: 'a-1',
    platform: 'linkedin',
    creator_id: 'p-1',
    handle: 'maria-silva',
    kind: 'own',
    status: 'active',
    display_name: 'Maria Silva',
    avatar_path: null,
    bio: 'Ajudo empresas a crescer.',
    external_url: null,
    is_verified: true,
    category: 'Head de Growth na Acme',
    origin: 'web',
    origin_detail: null,
    created_at: '2026-10-01T10:00:00Z',
    last_synced_at: '2026-10-15T10:00:00Z',
    followers: 12_345,
    following: null,
    igPostCount: null,
    postCount: 3,
    job: null,
    platform_data: { experience: [1, 2, 3, 4, 5].map(exp) },
    ...over,
  }
}

describe('LinkedInProfile', () => {
  it('mostra nome, headline, seguidores e o sobre', () => {
    render(<LinkedInProfile account={linkedin()} />)
    expect(screen.getByText('Maria Silva')).toBeInTheDocument()
    expect(screen.getByText('Head de Growth na Acme')).toBeInTheDocument()
    expect(screen.getByText('Ajudo empresas a crescer.')).toBeInTheDocument()
    expect(screen.getByText(/12,3 mil/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Abrir no LinkedIn/ })).toHaveAttribute(
      'href',
      'https://www.linkedin.com/in/maria-silva/',
    )
  })

  it('com 5 experiências mostra as 3 primeiras e "ver mais 2"; clicar abre o resto', async () => {
    const user = userEvent.setup()
    render(<LinkedInProfile account={linkedin()} />)
    const list = screen.getByRole('list', { name: 'Experiência' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(3)
    expect(within(list).getByText('Cargo 1 · Empresa 1')).toBeInTheDocument()
    expect(within(list).queryByText('Cargo 4 · Empresa 4')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'ver mais 2' }))
    expect(within(screen.getByRole('list', { name: 'Experiência' })).getAllByRole('listitem')).toHaveLength(5)
    expect(screen.getByText('Cargo 5 · Empresa 5')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'ver menos' }))
    expect(within(screen.getByRole('list', { name: 'Experiência' })).getAllByRole('listitem')).toHaveLength(3)
  })

  it('com até 3 experiências não há "ver mais"; sem experiências, a seção some', () => {
    const { rerender } = render(<LinkedInProfile account={linkedin({ platform_data: { experience: [exp(1), exp(2)] } })} />)
    expect(screen.queryByRole('button', { name: /ver mais/ })).not.toBeInTheDocument()
    rerender(<LinkedInProfile account={linkedin({ platform_data: {} })} />)
    expect(screen.queryByRole('list', { name: 'Experiência' })).not.toBeInTheDocument()
  })

  it('um sobre longo vem recolhido com "ver mais"', async () => {
    const user = userEvent.setup()
    render(<LinkedInProfile account={linkedin({ bio: 'a'.repeat(400) })} />)
    const more = screen.getByRole('button', { name: 'ver mais' })
    expect(screen.getByTestId('profile-bio')).toHaveAttribute('data-collapsed', 'true')
    await user.click(more)
    expect(screen.getByTestId('profile-bio')).toHaveAttribute('data-collapsed', 'false')
  })
})
