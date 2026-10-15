import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Progress } from '@/components/ui'

describe('Progress', () => {
  it('Progress com max null é indeterminado (aria-valuenow ausente)', () => {
    render(<Progress value={12} max={null} label="Coleta inicial" />)
    const bar = screen.getByRole('progressbar', { name: 'Coleta inicial' })
    expect(bar).not.toHaveAttribute('aria-valuenow')
    expect(bar).not.toHaveAttribute('aria-valuemax')
  })

  it('com max informa valor e máximo', () => {
    render(<Progress value={12} max={50} label="Coleta inicial" />)
    const bar = screen.getByRole('progressbar', { name: 'Coleta inicial' })
    expect(bar).toHaveAttribute('aria-valuenow', '12')
    expect(bar).toHaveAttribute('aria-valuemax', '50')
  })
})
