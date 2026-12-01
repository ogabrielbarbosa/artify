import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PipelineCardBody } from '../../src/components/pipeline/PipelineCard'
import type { PipelineCardItem } from '../../src/lib/queries/pipeline'

const DAY = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()

function item(over: Partial<PipelineCardItem> = {}): PipelineCardItem {
  return {
    id: 'c1',
    title: 'Card',
    format: 'reel',
    platform: 'instagram',
    status: 'idea',
    position: 1,
    source_type: 'free',
    origin: 'web',
    origin_detail: null,
    created_at: ago(30),
    updated_at: ago(1),
    source_post_id: null,
    source_reddit_post_id: null,
    source_research_idea_id: null,
    published_post_id: null,
    planned_for: null,
    sibling_group_id: null,
    // D — publicação
    publish_status: 'none',
    auto_publish: false,
    publish_error_code: null,
    publish_error: null,
    published_at: null,
    published_url: null,
    publish_job_id: null,
    siblings: [],
    sourceLabel: 'Livre',
    sourcePost: null,
    sourceReddit: null,
    publishedPost: null,
    has_canvas: false,
    ...over,
  }
}

const published = (over: Partial<NonNullable<PipelineCardItem['publishedPost']>> = {}) => ({
  id: 'p1',
  platform: 'instagram' as const,
  score_metric: 'views' as const,
  views: 12300,
  likes: 10,
  comments: 5,
  shares: 2,
  outlier_score: 3.4,
  outlier_tier: 'hit' as const,
  posted_at: ago(20),
  url: 'https://x',
  caption: null,
  thumbnail_url: null,
  ...over,
})

describe('PipelineCardBody', () => {
  it('card parado mostra o selo com a dica', () => {
    render(<PipelineCardBody card={item({ status: 'script', updated_at: ago(10) })} />)
    const badge = screen.getByText('parado há 10 d')
    expect(badge.closest('[title]')).toHaveAttribute('title', 'Sem edição há 10 dias')
  })

  it('card recente não tem selo', () => {
    render(<PipelineCardBody card={item({ updated_at: ago(2) })} />)
    expect(screen.queryByText(/parado há/)).toBeNull()
  })

  it('publicado no Instagram: multiplicador e views', () => {
    render(<PipelineCardBody card={item({ status: 'published', published_post_id: 'p1', publishedPost: published() })} />)
    expect(screen.getByText('3,4×')).toBeInTheDocument()
    expect(screen.getByLabelText('Views')).toHaveTextContent('12,3 mil')
    expect(screen.queryByText(/parado há/)).toBeNull()
  })

  it('publicado no LinkedIn: engajamento', () => {
    const p = published({ platform: 'linkedin', score_metric: 'engagement', views: null })
    render(<PipelineCardBody card={item({ platform: 'linkedin', format: 'text', status: 'published', published_post_id: 'p1', publishedPost: p })} />)
    expect(screen.getByLabelText('Engajamento')).toHaveTextContent('26')
    expect(screen.queryByLabelText('Views')).toBeNull()
  })

  it('publicado há 3 dias: medindo', () => {
    render(<PipelineCardBody card={item({ status: 'published', published_post_id: 'p1', publishedPost: published({ posted_at: ago(3) }) })} />)
    expect(screen.getByText('medindo')).toBeInTheDocument()
  })
})
