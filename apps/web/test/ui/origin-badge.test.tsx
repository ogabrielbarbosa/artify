import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { OriginBadge } from '@/components/ui'

describe('OriginBadge', () => {
  it('OriginBadge mcp/ChatGPT mostra "ChatGPT"', () => {
    render(<OriginBadge origin="mcp" originDetail="ChatGPT" />)
    expect(screen.getByText('ChatGPT')).toBeInTheDocument()
  })

  it('web mostra "Você" e automation "Automático"', () => {
    const { rerender } = render(<OriginBadge origin="web" originDetail={null} />)
    expect(screen.getByText('Você')).toBeInTheDocument()
    rerender(<OriginBadge origin="automation" originDetail={null} />)
    expect(screen.getByText('Automático')).toBeInTheDocument()
  })
})
