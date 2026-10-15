import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Avatar, initials } from '@/components/ui'

describe('Avatar', () => {
  it('sem foto mostra as iniciais; foto que falha cai para as iniciais', () => {
    expect(initials('Gabriel Barbosa')).toBe('GB')
    expect(initials('@clinica.sorriso')).toBe('CS')
    expect(initials('ana')).toBe('AN')

    const { rerender } = render(<Avatar name="Gabriel Barbosa" />)
    expect(screen.getByRole('img', { name: 'Gabriel Barbosa' })).toHaveTextContent('GB')

    rerender(<Avatar name="Gabriel Barbosa" src="https://example.localhost/a.jpg" />)
    fireEvent.error(screen.getByRole('img', { name: 'Gabriel Barbosa' }))
    expect(screen.getByRole('img', { name: 'Gabriel Barbosa' })).toHaveTextContent('GB')
  })
})
