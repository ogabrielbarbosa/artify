import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CarouselSummary } from '../../src/components/pipeline/CarouselFields'

const content = { slides: [], cta: null, caption: 'Legenda' }

describe('CarouselSummary: carrossel do Canva', () => {
  it('avisa que é do Canva, sem o link do editor do site', () => {
    render(<CarouselSummary cardId="c1" content={content} canvas={{ pages: 6, state: 'fresh' }} />)
    expect(screen.getByText(/Este carrossel é do Canva — abra no app artify/)).toBeInTheDocument()
    expect(screen.getByText('6 páginas')).toBeInTheDocument()
    expect(screen.getByText('Imagens prontas')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /editor de carrossel/ })).not.toBeInTheDocument()
  })

  it.each([
    ['stale', 'Imagens desatualizadas'],
    ['none', 'Imagens por gerar'],
  ] as const)('estado %s mostra "%s"', (state, label) => {
    render(<CarouselSummary cardId="c1" content={content} canvas={{ pages: 1, state }} />)
    expect(screen.getByText(label)).toBeInTheDocument()
  })
})
