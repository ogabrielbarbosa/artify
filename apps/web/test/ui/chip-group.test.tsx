import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ChipGroup } from '@/components/ui'

const tools = ['Notion', 'Obsidian', 'Figma', 'Canva']

describe('ChipGroup', () => {
  it('toggles options', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    const { rerender } = render(<ChipGroup label="Ferramentas" options={tools} value={[]} onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: 'Notion' }))
    expect(onChange).toHaveBeenLastCalledWith(['Notion'])
    rerender(<ChipGroup label="Ferramentas" options={tools} value={['Notion']} onChange={onChange} />)
    expect(screen.getByRole('button', { name: 'Notion' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Notion' }))
    expect(onChange).toHaveBeenLastCalledWith([])
  })

  it('single mode replaces', async () => {
    const onChange = vi.fn()
    const options = [
      { value: 'b2c', label: 'B2C' },
      { value: 'b2b', label: 'B2B' },
    ]
    render(<ChipGroup label="Mercado" options={options} value={['b2c']} multiple={false} onChange={onChange} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'B2B' }))
    expect(onChange).toHaveBeenCalledWith(['b2b'])
  })

  it('single mode unselects the chosen one', async () => {
    const onChange = vi.fn()
    render(<ChipGroup label="Mercado" options={['a', 'b']} value={['a']} multiple={false} onChange={onChange} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'a' }))
    expect(onChange).toHaveBeenCalledWith([])
  })

  it('respects max', () => {
    render(<ChipGroup label="Ferramentas" options={tools} value={['Notion', 'Obsidian', 'Figma']} max={3} onChange={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Canva' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Notion' })).toBeEnabled()
    expect(screen.getByText('Até 3')).toBeInTheDocument()
  })

  it('adds other and shows custom values as chips', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<ChipGroup label="Ferramentas" options={tools} value={['Notion']} allowOther onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: '+ outro' }))
    await user.type(screen.getByPlaceholderText('Digite e aperte Enter'), '  Miro {Enter}')
    expect(onChange).toHaveBeenCalledWith(['Notion', 'Miro'])
  })

  it('adds other without case duplicates', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<ChipGroup label="Ferramentas" options={tools} value={['Notion']} allowOther onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: '+ outro' }))
    await user.type(screen.getByPlaceholderText('Digite e aperte Enter'), 'notion{Enter}')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('matches options case-insensitively', async () => {
    const onChange = vi.fn()
    render(<ChipGroup label="Tom" options={['Direto', 'Didático']} value={['direto']} allowOther onChange={onChange} />)
    expect(screen.getByRole('button', { name: 'Direto' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getAllByRole('button')).toHaveLength(3)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Direto' }))
    expect(onChange).toHaveBeenCalledWith([])
  })

  it('"+ outro" with an existing option selects the option', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<ChipGroup label="Ferramentas" options={tools} value={['Figma']} allowOther onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: '+ outro' }))
    await user.type(screen.getByPlaceholderText('Digite e aperte Enter'), 'notion{Enter}')
    expect(onChange).toHaveBeenCalledWith(['Figma', 'Notion'])
  })

  it('"+ outro" commits the draft on blur', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<ChipGroup label="Ferramentas" options={tools} value={[]} allowOther onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: '+ outro' }))
    await user.type(screen.getByPlaceholderText('Digite e aperte Enter'), 'Miro')
    await user.tab()
    expect(onChange).toHaveBeenCalledWith(['Miro'])
  })

  it('"+ outro" Escape discards the draft', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<ChipGroup label="Ferramentas" options={tools} value={[]} allowOther onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: '+ outro' }))
    await user.type(screen.getByPlaceholderText('Digite e aperte Enter'), 'Miro{Escape}')
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '+ outro' })).toBeInTheDocument()
  })

  it('values outside options are removable chips', async () => {
    const onChange = vi.fn()
    render(<ChipGroup label="Ferramentas" options={tools} value={['Miro']} onChange={onChange} />)
    const chip = screen.getByRole('button', { name: /Miro/ })
    expect(chip).toHaveAttribute('aria-pressed', 'true')
    await userEvent.setup().click(chip)
    expect(onChange).toHaveBeenCalledWith([])
  })

  it('group has role and label, shows error', () => {
    render(<ChipGroup label="Ferramentas" options={tools} value={[]} onChange={vi.fn()} error="Escolha ao menos uma" />)
    expect(screen.getByRole('group', { name: 'Ferramentas' })).toBeInTheDocument()
    expect(screen.getByText('Escolha ao menos uma')).toBeInTheDocument()
  })
})
