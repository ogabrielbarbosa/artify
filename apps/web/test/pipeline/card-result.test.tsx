import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CardResult } from '../../src/components/pipeline/CardResult'
import type { PublishedPostResult } from '../../src/lib/pipeline'

const NOW = new Date('2026-10-26T12:00:00.000Z')
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString()

const post = (over: Partial<PublishedPostResult> = {}): PublishedPostResult => ({
  id: 'p1',
  platform: 'instagram',
  score_metric: 'views',
  views: 12300,
  likes: 10,
  comments: 5,
  shares: 2,
  outlier_score: 3.4,
  outlier_tier: 'hit',
  posted_at: ago(20),
  url: 'https://x',
  caption: null,
  thumbnail_url: null,
  ...over,
})

describe('CardResult', () => {
  it('Instagram: multiplicador, faixa, views e há quanto tempo', () => {
    render(<CardResult post={post()} now={NOW} />)
    const box = screen.getByRole('region', { name: 'Resultado' })
    expect(within(box).getByText(/Hit · 3,4×/)).toBeInTheDocument()
    expect(box).toHaveTextContent('12,3 mil views')
    expect(box).toHaveTextContent('publicado 6 out')
    expect(box).not.toHaveTextContent('Ainda medindo')
  })

  it('LinkedIn: engajamento com curtidas, comentários e compartilhamentos', () => {
    render(<CardResult post={post({ platform: 'linkedin', score_metric: 'engagement', views: null })} now={NOW} />)
    const box = screen.getByRole('region', { name: 'Resultado' })
    for (const t of ['Engajamento', 'Curtidas', 'Comentários', 'Compartilhamentos']) expect(box).toHaveTextContent(t)
    expect(box).toHaveTextContent('26')
    expect(box).not.toHaveTextContent('views')
  })

  it('post de 3 dias: ainda medindo', () => {
    render(<CardResult post={post({ posted_at: ago(3) })} now={NOW} />)
    expect(screen.getByText('Ainda medindo: o número sobe até uns 14 dias')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Resultado' })).toHaveTextContent('publicado há 3 d')
  })

  it('sem multiplicador explica por quê', () => {
    render(<CardResult post={post({ outlier_score: null, outlier_tier: null })} now={NOW} />)
    expect(screen.getByText('Poucos posts anteriores para comparar (precisa de 5)')).toBeInTheDocument()
  })
})
