import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { CrossNetworkNameCheck } from '../../src/components/connections/CrossNetworkNameCheck'

const ig = { id: 'ig-1', display_name: 'Clínica Sorriso' }
const li = { id: 'li-1', display_name: 'Ana Silva' }

// F — Instagram × LinkedIn da mesma pessoa: aviso que não bloqueia e some com "Sim".
describe('CrossNetworkNameCheck', () => {
  beforeEach(() => localStorage.clear())

  it('nomes diferentes: pergunta se é a mesma pessoa; "Sim, sou eu" some e lembra', async () => {
    const { unmount } = render(<CrossNetworkNameCheck instagram={ig} linkedin={li} />)
    expect(screen.getByText('Seu Instagram é de Clínica Sorriso e seu LinkedIn de Ana Silva. São a mesma pessoa?')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Sim, sou eu' }))
    expect(screen.queryByText(/São a mesma pessoa/)).not.toBeInTheDocument()
    unmount()
    render(<CrossNetworkNameCheck instagram={ig} linkedin={li} />)
    expect(screen.queryByText(/São a mesma pessoa/)).not.toBeInTheDocument()
  })

  it('mesmo nome ou só uma rede: nada', () => {
    const { container } = render(<CrossNetworkNameCheck instagram={{ id: 'a', display_name: 'Ana Silva' }} linkedin={li} />)
    expect(container).toBeEmptyDOMElement()
    const only = render(<CrossNetworkNameCheck instagram={ig} linkedin={null} />)
    expect(only.container).toBeEmptyDOMElement()
  })
})
