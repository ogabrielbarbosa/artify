import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  summary: null as Row | null,
  rpcCalls: [] as [string, Row][],
}))

vi.mock('../../src/lib/supabase-browser', () => {
  function builder(table: string) {
    const b = {
      select: () => b,
      eq: () => b,
      then: (resolve: (r: { data: Row[]; error: null }) => unknown) => Promise.resolve({ data: db.tables[table] ?? [], error: null }).then(resolve),
    }
    return b
  }
  return {
    getSupabaseBrowser: () => ({
      from: (t: string) => builder(t),
      rpc: async (name: string, args: Row) => {
        db.rpcCalls.push([name, args])
        return { data: name === 'official_summary' && db.summary ? [db.summary] : [], error: null }
      },
    }),
  }
})

import { OfficialMetrics, officialPanelAccount } from '../../src/components/dashboard/OfficialMetrics'

const range = { from: new Date('2026-09-14T00:00:00Z'), to: new Date('2026-10-14T00:00:00Z') }
const conn = (over: Row = {}): Row => ({ platform: 'instagram', status: 'active', can_read_insights: true, account_id: 'a-ig', ...over })

function renderPanel() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return render(<OfficialMetrics companyId="c-1" accountId="a-ig" range={range} />, { wrapper: wrap })
}

beforeEach(() => {
  db.tables = { platform_connection_public: [], account: [], pipeline_card: [] }
  db.summary = null
  db.rpcCalls = []
})

describe('OfficialMetrics', () => {
  it('com dados: alcance, tempo médio e a nota de atraso', async () => {
    db.tables.platform_connection_public = [conn()]
    db.summary = {
      posts_with_data: 4,
      reach: 31544,
      saves: 312,
      shares: 95,
      follows: 41,
      profile_visits: 260,
      median_reach: 8000,
      median_avg_watch_ms: 7412,
      last_captured_at: '2026-10-13T07:00:00Z',
    }
    renderPanel()
    expect(await screen.findByText('Alcance')).toBeInTheDocument()
    expect(screen.getByText('31,5 mil')).toBeInTheDocument()
    expect(screen.getByText('7,4 s')).toBeInTheDocument()
    expect(screen.getByText(/Instagram oficial · até 48h de atraso · atualizado/)).toBeInTheDocument()
    expect(db.rpcCalls.find(([n]) => n === 'official_summary')![1]).toMatchObject({ p_account_id: 'a-ig' })
  })

  it('sem conexão: convite com link para /conectar/redes', async () => {
    renderPanel()
    const link = await screen.findByRole('link', { name: /Conecte o Instagram para ver alcance, salvamentos e tempo assistido/ })
    expect(link).toHaveAttribute('href', '/conectar/redes')
  })

  it('conexão sem o escopo de insights conta como sem conexão', async () => {
    db.tables.platform_connection_public = [conn({ can_read_insights: false })]
    renderPanel()
    expect(await screen.findByRole('link', { name: /Conecte o Instagram/ })).toBeInTheDocument()
  })

  it('conectado sem dados ainda: próxima coleta', async () => {
    db.tables.platform_connection_public = [conn()]
    db.summary = { posts_with_data: 0 }
    renderPanel()
    expect(await screen.findByText(/As métricas oficiais chegam na próxima coleta, às 4h/)).toBeInTheDocument()
  })
})

describe('officialPanelAccount', () => {
  const accounts = [
    { id: 'a-ig', kind: 'own', platform: 'instagram' },
    { id: 'a-li', kind: 'own', platform: 'linkedin' },
  ] as const
  it('conta própria do Instagram em "Todas" ou no Instagram; nada no LinkedIn nem com rival escolhido', () => {
    expect(officialPanelAccount([...accounts], null, true)).toBe('a-ig')
    expect(officialPanelAccount([...accounts], 'instagram', true)).toBe('a-ig')
    expect(officialPanelAccount([...accounts], 'linkedin', true)).toBeNull()
    expect(officialPanelAccount([...accounts], null, false)).toBeNull()
    expect(officialPanelAccount([accounts[1]], null, true)).toBeNull()
  })
})
