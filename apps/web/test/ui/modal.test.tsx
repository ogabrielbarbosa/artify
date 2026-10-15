import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Button, Modal } from '@/components/ui'

describe('Modal', () => {
  it('abre pelo gatilho, prende o foco e fecha com Esc', async () => {
    const user = userEvent.setup()
    render(
      <Modal trigger={<Button>Abrir</Button>} title="Conectar assistente">
        corpo
      </Modal>,
    )
    await user.click(screen.getByRole('button', { name: 'Abrir' }))
    expect(screen.getByRole('dialog', { name: 'Conectar assistente' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Abrir' })).toHaveFocus()
  })
})
