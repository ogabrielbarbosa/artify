import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { JobIndicator } from '../../src/components/shell/JobIndicator'
import type { JobRow } from '../../src/lib/queries/jobs'

const job = (over: Partial<JobRow> = {}): JobRow => ({
  id: 'j-1',
  kind: 'ingest_account',
  status: 'running',
  progress: 12,
  total: 50,
  account_id: 'a-1',
  created_at: '2026-10-14T12:00:00Z',
  account: { handle: 'fulano' },
  ...over,
})

describe('JobIndicator', () => {
  it('JobIndicator mostra "Coleta inicial @fulano — 12 de 50" e some sem jobs', () => {
    const { container, rerender } = render(<JobIndicator jobs={[job()]} />)
    expect(screen.getByText('Coleta inicial @fulano — 12 de 50')).toBeInTheDocument()
    expect(screen.getByRole('link')).toHaveAttribute('href', '/conexoes/coletas')
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '12')

    rerender(<JobIndicator jobs={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('total nulo → barra indeterminada', () => {
    render(<JobIndicator jobs={[job({ kind: 'sync_reddit', account: null, account_id: null, total: null, progress: 0 })]} />)
    expect(screen.getByText('Reddit — Em andamento')).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow')
  })

  it('um item por job ativo', () => {
    render(
      <JobIndicator
        jobs={[job(), job({ id: 'j-2', kind: 'analyze_url', progress: 0, total: 1, account: { handle: 'rival' } })]}
      />,
    )
    expect(screen.getAllByRole('progressbar')).toHaveLength(2)
    expect(screen.getByText('Análise de link @rival — 0 de 1')).toBeInTheDocument()
  })
})
