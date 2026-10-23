import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const sb = vi.hoisted(() => ({ quota: null as Record<string, unknown> | null, rpc: vi.fn() }))
vi.mock('../../src/lib/supabase-browser', () => ({
  getSupabaseBrowser: () => ({
    rpc: async (fn: string, args: unknown) => {
      sb.rpc(fn, args)
      return { data: sb.quota ? [sb.quota] : [], error: null }
    },
  }),
}))

import { WeekQuota } from '../../src/components/pipeline/WeekQuota'

function renderQuota() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <WeekQuota companyId="c-1" />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  sb.quota = null
  sb.rpc.mockReset()
})

describe('WeekQuota', () => {
  it('com meta: publicados, agendados e meta', async () => {
    sb.quota = { week_start: '2026-10-19', week_end: '2026-10-25', target: 2, planned: 1, published: 1 }
    renderQuota()
    expect(await screen.findByText('Semana: 1 publicado · 1 agendado · meta 2')).toBeInTheDocument()
    expect(sb.rpc).toHaveBeenCalledWith('week_quota', { p_company: 'c-1' })
  })

  it('plural', async () => {
    sb.quota = { week_start: '2026-10-19', week_end: '2026-10-25', target: 7, planned: 3, published: 2 }
    renderQuota()
    expect(await screen.findByText('Semana: 2 publicados · 3 agendados · meta 7')).toBeInTheDocument()
  })

  it('sem meta: convite com link para Meu negócio', async () => {
    sb.quota = { week_start: '2026-10-19', week_end: '2026-10-25', target: null, planned: 0, published: 0 }
    renderQuota()
    const link = await screen.findByRole('link', { name: 'Defina quantos conteúdos por semana em Meu negócio' })
    expect(link).toHaveAttribute('href', '/configuracoes#meu-negocio')
  })
})
