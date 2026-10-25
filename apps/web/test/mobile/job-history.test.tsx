import { render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JobHistoryItem } from '../../src/lib/queries/connections'

vi.mock('../../src/lib/workspace', () => ({ useWorkspace: () => ({ companyId: 'c-1' }) }))
const job: JobHistoryItem = {
  id: 'j-1',
  kind: 'ingest_account',
  status: 'succeeded',
  progress: 12,
  total: 50,
  error: null,
  origin: 'web',
  origin_detail: null,
  account_id: 'a-1',
  created_at: '2026-10-25T12:00:00Z',
  started_at: '2026-10-25T12:00:00Z',
  finished_at: '2026-10-25T12:03:00Z',
  account: { handle: 'fulano' },
}
vi.mock('../../src/lib/queries/connections', async (orig) => ({
  ...(await orig<object>()),
  useJobHistory: () => ({ isPending: false, isError: false, data: [job] }),
}))

import { JobHistory } from '../../src/components/connections/JobHistory'

function setMobile(mobile: boolean) {
  window.matchMedia = vi.fn().mockImplementation((q: string) => ({
    matches: mobile && q.includes('max-width'),
    media: q,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia
}

afterEach(() => {
  // @ts-expect-error volta ao jsdom sem matchMedia
  delete window.matchMedia
})

describe('JobHistory no celular', () => {
  it('no celular vira lista de cartões com link para o detalhe', () => {
    setMobile(true)
    render(<JobHistory activeJobs={[]} />)
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    const item = screen.getByRole('listitem')
    expect(within(item).getByRole('link')).toHaveAttribute('href', '/conexoes/coletas/j-1')
    expect(item).toHaveTextContent('@fulano')
    expect(item).toHaveTextContent('12 de 50')
  })

  it('no desktop segue a tabela', () => {
    setMobile(false)
    render(<JobHistory activeJobs={[]} />)
    expect(screen.getByRole('table')).toBeInTheDocument()
  })
})
