import { DndContext } from '@dnd-kit/core'
import { SortableContext } from '@dnd-kit/sortable'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PipelineCard } from '../../src/components/pipeline/PipelineCard'
import type { PipelineCardItem } from '../../src/lib/queries/pipeline'

function item(over: Partial<PipelineCardItem> = {}): PipelineCardItem {
  const now = new Date().toISOString()
  return {
    id: 'c1',
    title: 'Card',
    format: 'carousel',
    platform: 'instagram',
    status: 'idea',
    position: 1,
    source_type: 'free',
    origin: 'web',
    origin_detail: null,
    created_at: now,
    updated_at: now,
    source_post_id: null,
    source_reddit_post_id: null,
    source_research_idea_id: null,
    published_post_id: null,
    planned_for: null,
    sibling_group_id: null,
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

function renderCard(card: PipelineCardItem, onOpen = vi.fn()) {
  render(
    <DndContext>
      <SortableContext items={[card.id]}>
        <ul>
          <PipelineCard card={card} onOpen={onOpen} />
        </ul>
      </SortableContext>
    </DndContext>,
  )
  return onOpen
}

describe('PipelineCard: botão do editor', () => {
  it('carrossel do Instagram abre o editor de carrossel', () => {
    renderCard(item({ id: 'k-1', format: 'carousel' }))
    expect(screen.getByRole('link', { name: 'Abrir editor' })).toHaveAttribute('href', '/carrosseis/k-1')
  })

  it('documento do LinkedIn também abre o editor', () => {
    renderCard(item({ id: 'd-1', format: 'document', platform: 'linkedin' }))
    expect(screen.getByRole('link', { name: 'Abrir editor' })).toHaveAttribute('href', '/carrosseis/d-1')
  })

  it.each(['reel', 'text', 'image', 'video'] as const)('%s ainda não tem editor', (format) => {
    renderCard(item({ format }))
    expect(screen.queryByRole('link', { name: 'Abrir editor' })).not.toBeInTheDocument()
  })

  it('carrossel do Canva não abre o editor do site: mostra que está no app', () => {
    renderCard(item({ id: 'k-2', format: 'carousel', has_canvas: true }))
    expect(screen.queryByRole('link', { name: 'Abrir editor' })).not.toBeInTheDocument()
    expect(screen.getByText('No Canva do app artify')).toBeInTheDocument()
  })

  it('clicar no botão não abre o painel do card', () => {
    const onOpen = renderCard(item())
    const link = screen.getByRole('link', { name: 'Abrir editor' })
    link.addEventListener('click', (e) => e.preventDefault())
    fireEvent.click(link)
    expect(onOpen).not.toHaveBeenCalled()
  })
})
