import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { LinkedInProfile } from '@/components/connections/LinkedInProfile'
import type { AccountListItem } from '@/lib/queries/connections'

const exp = (n: number) => ({
  position: `Cargo ${n}`,
  companyName: `Empresa ${n}`,
  duration: `${n} anos`,
  startDate: `jan 20${30 - n}`,
  endDate: n === 1 ? 'Present' : `dez 20${30 - n}`,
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

// Forma guardada por normalizeLiProfile (packages/integrations): datas viram o `.text` do actor.
const NORMALIZED_FIXTURE_EXPERIENCE = [
  { position: 'Head de Growth', companyName: 'Acme', duration: '3 anos', startDate: 'jan 2023', endDate: 'Present', description: 'Lidero aquisição.' },
  { position: 'Analista', companyName: 'Beta', duration: '2 anos', startDate: 'jan 2021', endDate: 'dez 2022', description: null },
]

describe('LinkedInProfile', () => {
  it('lê as experiências como o normalizador guarda (datas em texto) e mostra o período', () => {
    render(<LinkedInProfile account={linkedin({ platform_data: { experience: NORMALIZED_FIXTURE_EXPERIENCE } })} />)
    expect(screen.getByText('Head de Growth · Acme')).toBeInTheDocument()
    expect(screen.getByText('jan 2023 – Present · 3 anos')).toBeInTheDocument()
    expect(screen.getByText('jan 2021 – dez 2022 · 2 anos')).toBeInTheDocument()
  })

  it('aceita também a data como objeto { text } do actor', () => {
    const experience = [{ position: 'Dev', companyName: 'X', startDate: { text: 'mar 2020', year: 2020 }, endDate: { text: 'Present' } }]
    render(<LinkedInProfile account={linkedin({ platform_data: { experience } })} />)
    expect(screen.getByText('mar 2020 – Present')).toBeInTheDocument()
  })

  it('ordena: cargo atual primeiro, depois início mais novo; sem datas, a ordem guardada', () => {
    const e = (position: string, startDate: string | null, endDate: string | null) => ({
      position, companyName: 'Emp', duration: null, startDate, endDate, description: null,
    })
    const experience = [
      e('Antigo', 'jan 2010', 'dez 2012'),
      e('Meio', 'mar 2018', 'dez 2020'),
      e('Atual', 'jun 2015', 'Present'),
      e('Recente', 'out 2021', 'dez 2022'),
      e('SemData A', null, 'dez 2001'),
      e('SemData B', null, 'dez 2001'),
    ]
    render(<LinkedInProfile account={linkedin({ platform_data: { experience } })} />)
    const names = within(screen.getByRole('list', { name: 'Experiência' }))
      .getAllByRole('listitem')
      .map((li) => li.textContent?.split(' · ')[0])
    expect(names).toEqual(['Atual', 'Recente', 'Meio', 'Antigo', 'SemData A', 'SemData B'])
  })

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

  it('mostra todas as experiências e o sobre inteiro, sem "ver mais"', () => {
    render(<LinkedInProfile account={linkedin({ bio: 'a'.repeat(400) })} />)
    const list = screen.getByRole('list', { name: 'Experiência' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(5)
    expect(within(list).getByText('Cargo 5 · Empresa 5')).toBeInTheDocument()
    expect(screen.getByTestId('profile-bio')).not.toHaveClass('line-clamp-4')
    expect(screen.queryByRole('button', { name: /ver mais/ })).not.toBeInTheDocument()
  })

  it('sem experiências, a seção some', () => {
    render(<LinkedInProfile account={linkedin({ platform_data: {} })} />)
    expect(screen.queryByRole('list', { name: 'Experiência' })).not.toBeInTheDocument()
  })
})
