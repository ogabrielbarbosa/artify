import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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
  onVisual: vi.fn(),
  onImages: vi.fn(),
}

describe('TopBar', () => {
  it('título sozinho; rede e bolinha do status à direita, levando à pipeline', () => {
    render(<TopBar {...props} />)
    expect(screen.getByRole('heading', { name: 'Meu carrossel' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Instagram · Roteiro · abrir na pipeline' })).toHaveAttribute('href', '/pipeline?card=k-1')
    expect(screen.queryByText('Imagens desatualizadas')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Ver como vai sair' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Baixar imagens' })).toBeInTheDocument()
  })

  it('"Visual" fica à esquerda do "Baixar imagens" e abre o painel', () => {
    const onVisual = vi.fn()
    render(<TopBar {...props} onVisual={onVisual} visualOpen />)
    const visual = screen.getByRole('button', { name: 'Visual' })
    expect(visual).toHaveAttribute('aria-expanded', 'true')
    expect(visual.compareDocumentPosition(screen.getByRole('button', { name: 'Baixar imagens' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    visual.click()
    expect(onVisual).toHaveBeenCalledOnce()
  })

  it('hover na rede mostra o status da pipeline', async () => {
    render(<TopBar {...props} />)
    await userEvent.setup().hover(screen.getByRole('link', { name: /abrir na pipeline/ }))
    expect((await screen.findAllByText('Instagram · Roteiro')).length).toBeGreaterThan(0)
  })

  it('"Claude editando" só com o Claude ao vivo', () => {
    const { rerender } = render(<TopBar {...props} />)
    expect(screen.queryByText('Claude editando')).toBeNull()
    rerender(<TopBar {...props} claudeEditing />)
    expect(screen.getByText('Claude editando')).toBeInTheDocument()
  })
})
