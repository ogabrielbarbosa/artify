import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Metric } from '@/components/ui'

describe('Metric', () => {
  it('Metric nulo mostra "—" e a dica de curtidas ocultas', async () => {
    const { container } = render(<Metric value={null} metric="likes" />)
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(container).not.toHaveTextContent('0')
    await userEvent.setup().tab()
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Curtidas ocultas pela conta')
  })

  it('zero de verdade aparece como 0 e números são compactos', () => {
    const { rerender } = render(<Metric value={0} metric="views" />)
    expect(screen.getByText('0')).toBeInTheDocument()
    rerender(<Metric value={12345} metric="views" />)
    expect(screen.getByText('12,3 mil')).toBeInTheDocument()
  })
})
