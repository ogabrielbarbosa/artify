import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TopBar } from '@/components/carousel/deck/TopBar'

const props = {
  cardId: 'k-1',
  title: 'Meu carrossel',
  platform: 'instagram' as const,
  status: 'script' as const,
  save: 'saved' as const,
  images: 'stale' as const,
  onActivity: vi.fn(),
  onCaption: vi.fn(),
  onImages: vi.fn(),
}

describe('TopBar', () => {
  it('só o título, o ícone da rede e a bolinha do status, que leva à pipeline', () => {
    render(<TopBar {...props} />)
    expect(screen.getByRole('heading', { name: 'Meu carrossel' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Instagram' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Roteiro · abrir na pipeline' })).toHaveAttribute('href', '/pipeline?card=k-1')
    expect(screen.queryByText('Imagens desatualizadas')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Ver como vai sair' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Baixar imagens' })).toBeInTheDocument()
  })

  it('"Claude editando" só com o Claude ao vivo', () => {
    const { rerender } = render(<TopBar {...props} />)
    expect(screen.queryByText('Claude editando')).toBeNull()
    rerender(<TopBar {...props} claudeEditing />)
    expect(screen.getByText('Claude editando')).toBeInTheDocument()
  })
})
