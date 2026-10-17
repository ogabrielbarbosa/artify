import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CARD_FORMATS as CORE_CARD_FORMATS } from '@repo/core'
import { seeMoreCut, TextFields } from '../../src/components/pipeline/TextFields'
import { CARD_FORMATS } from '../../src/lib/labels'

const empty = { hook: null, body: null, cta: null, hashtags: [] }

describe('CARD_FORMATS', () => {
  it('é igual ao do core', () => {
    expect(CARD_FORMATS).toEqual(CORE_CARD_FORMATS)
  })
})

describe('seeMoreCut', () => {
  it('corta em 210 caracteres', () => {
    expect(seeMoreCut('a'.repeat(300))).toBe(210)
    expect(seeMoreCut('a'.repeat(210))).toBeNull()
  })

  it('corta na terceira quebra de linha quando ela vem antes', () => {
    expect(seeMoreCut('um\ndois\ntrês\nquatro')).toBe(12)
    expect(seeMoreCut('um\ndois\ntrês')).toBeNull()
  })
})

describe('TextFields', () => {
  it('com 300 caracteres mostra o divisor depois do caractere 210', () => {
    const body = 'a'.repeat(210) + 'b'.repeat(90)
    render(<TextFields content={{ ...empty, body }} onChange={() => {}} />)
    const divider = screen.getByRole('separator', { name: 'Corte do ver mais' })
    const visible = screen.getByTestId('see-more-visible')
    const hidden = screen.getByTestId('see-more-hidden')
    expect(visible.textContent).toBe('a'.repeat(210))
    expect(hidden.textContent).toBe('b'.repeat(90))
    expect(visible.compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(divider.compareDocumentPosition(hidden) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('300 caracteres')).toBeInTheDocument()
  })

  it('texto curto não tem divisor', () => {
    render(<TextFields content={{ ...empty, body: 'curto' }} onChange={() => {}} />)
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
  })
})
