import { render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProfileHeader } from '@/components/connections/ProfileHeader'
import { avatarUrl } from '@/lib/avatar'
import type { AccountListItem } from '@/lib/queries/connections'

const SUPABASE_URL = 'http://supabase.test'

function own(over: Partial<AccountListItem> = {}): AccountListItem {
  return {
    id: 'a-1',
    platform: 'instagram',
    creator_id: null,
    handle: 'ogabarbosa',
    kind: 'own',
    status: 'active',
    display_name: 'Gabriel Barbosa',
    avatar_path: 'c/a/x.jpg',
    bio: null,
    external_url: null,
    is_verified: true,
    category: 'Criador de conteúdo digital',
    origin: 'web',
    origin_detail: null,
    created_at: '2026-10-01T10:00:00Z',
    last_synced_at: '2026-10-15T10:00:00Z',
    followers: 7965,
    following: 302,
    igPostCount: 9,
    postCount: 9,
    job: null,
    platform_data: {},
    ...over,
  }
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE_URL)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('avatarUrl', () => {
  it('monta a URL pública do bucket avatars; sem caminho, null', () => {
    expect(avatarUrl('c/a/x.jpg')).toBe(`${SUPABASE_URL}/storage/v1/object/public/avatars/c/a/x.jpg`)
    expect(avatarUrl(null)).toBeNull()
  })

  it('sem NEXT_PUBLIC_SUPABASE_URL → null; barra final da base é aparada', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '')
    expect(avatarUrl('c/a/x.jpg')).toBeNull()
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', `${SUPABASE_URL}/`)
    expect(avatarUrl('c/a/x.jpg')).toBe(`${SUPABASE_URL}/storage/v1/object/public/avatars/c/a/x.jpg`)
  })
})

describe('ProfileHeader', () => {
  it('mostra foto, @, selo de verificado, nome, categoria e as métricas do último snapshot', () => {
    render(<ProfileHeader account={own()} />)

    expect(screen.getByRole('img', { name: 'Gabriel Barbosa' })).toHaveAttribute(
      'src',
      `${SUPABASE_URL}/storage/v1/object/public/avatars/c/a/x.jpg`,
    )
    expect(screen.getByText('@ogabarbosa')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Conta verificada' })).toBeInTheDocument()
    expect(screen.getByText('Gabriel Barbosa')).toBeInTheDocument()
    expect(screen.getByText(/Criador de conteúdo digital/)).toBeInTheDocument()

    const metrics = within(screen.getByRole('list', { name: 'Números do perfil' })).getAllByRole('listitem')
    expect(metrics.map((m) => m.textContent)).toEqual(['9 posts', '7.965 seguidores', '302 seguindo'])
  })

  it('sem verificado, sem selo', () => {
    render(<ProfileHeader account={own({ is_verified: false })} />)
    expect(screen.queryByRole('img', { name: 'Conta verificada' })).not.toBeInTheDocument()
  })

  it('bio mantém as quebras de linha e a menção vira link; e-mail não', () => {
    render(<ProfileHeader account={own({ bio: 'SJC - SP\n@liderhub.ai 🚀\ncontato@site.com' })} />)

    const bio = screen.getByTestId('profile-bio')
    expect(bio.tagName).toBe('P')
    expect(bio).toHaveClass('whitespace-pre-line')
    expect(bio.textContent).toBe('SJC - SP\n@liderhub.ai 🚀\ncontato@site.com')

    const links = within(bio).getAllByRole('link')
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveTextContent('@liderhub.ai')
    expect(links[0]).toHaveAttribute('href', 'https://www.instagram.com/liderhub.ai/')
    expect(within(bio).queryByRole('link', { name: /site\.com/ })).not.toBeInTheDocument()
  })

  it('ponto final da menção fica como texto', () => {
    render(<ProfileHeader account={own({ bio: 'Parceria com @studio.norte.' })} />)
    const bio = screen.getByTestId('profile-bio')
    const link = within(bio).getByRole('link')
    expect(link).toHaveTextContent('@studio.norte')
    expect(link).toHaveAttribute('href', 'https://www.instagram.com/studio.norte/')
    expect(bio.textContent).toBe('Parceria com @studio.norte.')
  })

  it('link da bio aparece sem https:// e abre em nova aba', () => {
    render(<ProfileHeader account={own({ external_url: 'https://liderhub.ai/x' })} />)
    const link = screen.getByRole('link', { name: 'liderhub.ai/x' })
    expect(link).toHaveAttribute('href', 'https://liderhub.ai/x')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('link que não é http(s) aparece como texto, sem link', () => {
    render(<ProfileHeader account={own({ external_url: 'javascript:alert(1)' })} />)
    expect(screen.getByText('javascript:alert(1)')).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('sem snapshot: "Aguardando a primeira coleta" no lugar das métricas; sem foto, iniciais', () => {
    render(
      <ProfileHeader
        account={own({
          avatar_path: null,
          followers: null,
          following: null,
          igPostCount: null,
          last_synced_at: null,
          display_name: null,
          category: null,
          is_verified: false,
        })}
      />,
    )
    expect(screen.getByText('Aguardando a primeira coleta')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Números do perfil' })).not.toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'ogabarbosa' })).toHaveTextContent('OG')
  })
})
