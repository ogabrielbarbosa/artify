import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { OutlierBadge } from '@/components/ui'

describe('OutlierBadge', () => {
  it('OutlierBadge viral mostra "Viral · 5,2×"; null mostra "Sem base" com a dica', async () => {
    const { unmount } = render(<OutlierBadge tier="viral" score={5.23} />)
    expect(screen.getByText('Viral · 5,2×')).toBeInTheDocument()
    unmount()

    render(<OutlierBadge tier={null} score={null} />)
    const badge = screen.getByText('Sem base')
    expect(badge).toBeInTheDocument()
    await userEvent.setup().tab()
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Precisamos de pelo menos 5 posts anteriores desta conta',
    )
  })

  it('tamanho grande acrescenta "a mediana"', () => {
    render(<OutlierBadge tier="hit" score={2.8} size="lg" />)
    expect(screen.getByText('Hit · 2,8× a mediana')).toBeInTheDocument()
  })

  it('com a métrica do score, a dica diz "por views" ou "por engajamento"', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<OutlierBadge tier="hit" score={2.8} metric="engagement" />)
    await user.tab()
    expect(await screen.findByRole('tooltip')).toHaveTextContent('por engajamento')
    unmount()

    render(<OutlierBadge tier="hit" score={2.8} metric="views" />)
    await user.tab()
    expect(await screen.findByRole('tooltip')).toHaveTextContent('por views')
  })
})
