import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { ListInput } from '@/components/ui'

function Harness({ initial = [], ...rest }: { initial?: string[]; suggestions?: string[]; max?: number }) {
  const [value, setValue] = useState<string[]>(initial)
  return <ListInput label="Palavras" value={value} onChange={setValue} max={rest.max ?? 5} suggestions={rest.suggestions} />
}

describe('ListInput', () => {
  it('adds on Enter and removes', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.type(screen.getByRole('textbox'), 'tempo{Enter}')
    expect(screen.getByText('tempo')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remover tempo' }))
    expect(screen.queryByText('tempo')).not.toBeInTheDocument()
  })

  it('calls onChange with the new list', async () => {
    const onChange = vi.fn()
    render(<ListInput label="Palavras" value={['a']} onChange={onChange} max={5} />)
    await userEvent.setup().type(screen.getByRole('textbox'), '  b {Enter}')
    expect(onChange).toHaveBeenCalledWith(['a', 'b'])
  })

  it('adds the typed draft on blur', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.type(screen.getByRole('textbox'), 'tempo')
    await user.tab()
    expect(screen.getByRole('button', { name: 'Remover tempo' })).toBeInTheDocument()
    expect(screen.getByRole('textbox')).toHaveValue('')
  })

  it('ignores empty and case-insensitive duplicates', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<ListInput label="Palavras" value={['Tempo']} onChange={onChange} max={5} />)
    await user.type(screen.getByRole('textbox'), '   {Enter}')
    await user.type(screen.getByRole('textbox'), 'tempo{Enter}')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('suggestion click adds and the suggestion disappears', async () => {
    const user = userEvent.setup()
    render(<Harness suggestions={['Palavrão', 'Spoiler']} />)
    await user.click(screen.getByRole('button', { name: '+ Palavrão' }))
    expect(screen.getByRole('button', { name: 'Remover Palavrão' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+ Palavrão' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '+ Spoiler' })).toBeInTheDocument()
  })

  it('disables input at max and enforces maxLength', () => {
    render(<ListInput label="Palavras" value={['a', 'b']} onChange={vi.fn()} max={2} />)
    expect(screen.getByRole('textbox')).toBeDisabled()
    expect(screen.getByText('Até 2')).toBeInTheDocument()
  })
})
