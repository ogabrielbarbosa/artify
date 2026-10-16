import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

type Row = Record<string, unknown>
/** "Banco" lido pelo Supabase falso: tabelas e respostas das funções (por nome). */
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  rpc: {} as Record<string, (args: Row) => Row[]>,
  rpcCalls: [] as [string, Row][],
  filters: [] as [string, string, unknown][],
}))

vi.mock('../../src/lib/supabase-browser', () => {
  const read = (r: Row, path: string): unknown =>
    path.split('.').reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Row)[k] : undefined), r)
  function builder(table: string) {
    const preds: ((r: Row) => boolean)[] = []
    const b = {
      select: () => b,
      eq: (col: string, value: unknown) => {
        db.filters.push([table, col, value])
        if (col !== 'company_id') preds.push((r) => read(r, col) === value)
        return b
      },
      in: (col: string, values: unknown[]) => {
        db.filters.push([table, col, values])
        preds.push((r) => values.includes(read(r, col)))
        return b
      },
      not: () => b,
      is: () => b,
      gte: () => b,
      lt: () => b,
      order: () => b,
      range: () => b,
      limit: () => b,
      then: (resolve: (r: { data: Row[]; error: null; count: number }) => unknown) => {
        const rows = (db.tables[table] ?? []).filter((r) => preds.every((p) => p(r)))
        return Promise.resolve({ data: rows, error: null, count: rows.length }).then(resolve)
      },
    }
    return b
  }
  const channel = { on: () => channel, subscribe: () => channel }
  return {
    getSupabaseBrowser: () => ({
      auth: {
        getSession: async () => ({ data: { session: { access_token: 'tok' } }, error: null }),
        refreshSession: async () => ({ data: { session: null }, error: new Error('no') }),
      },
      from: (table: string) => builder(table),
      rpc: async (name: string, args: Row) => {
        db.rpcCalls.push([name, args])
        return { data: db.rpc[name]?.(args) ?? [], error: null }
      },
      channel: () => channel,
      removeChannel: async () => {},
    }),
  }
})

import DashboardPage from '../../src/app/(app)/page'
import { AppProviders } from '../../src/components/shell/AppShell'
import { setActingCompany } from '../../src/lib/api'
import { variation } from '../../src/lib/queries/dashboard'

const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let ownStatus = 'active'
let hasOwn = true

async function api(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input))
  if (`${init?.method ?? 'GET'} ${url.pathname}` === 'GET /v1/me') {
    return json(200, {
      user: { id: 'u-1', email: 'ana@clinica.com', name: 'Ana', isPlatformAdmin: false },
      company: { id: 'c-1', name: 'Clínica Sorriso', niche: null },
      actingAsAdmin: !hasOwn,
      ownAccount: hasOwn ? { id: 'a-own', handle: 'clinicasorriso', status: ownStatus } : null,
    })
  }
  return json(404, { error: 'not_found' })
}

function account(id: string, handle: string, kind: string, over: Row = {}): Row {
  return {
    id,
    handle,
    kind,
    status: 'active',
    display_name: null,
    avatar_path: null,
    bio: null,
    external_url: null,
    is_verified: false,
    category: null,
    origin: 'web',
    origin_detail: null,
    created_at: '2026-10-01T12:00:00Z',
    last_synced_at: '2026-10-14T12:00:00Z',
    snapshots: [{ followers: 12_384, captured_at: '2026-10-14T12:00:00Z' }],
    jobs: [],
    posts: [{ count: 50 }],
    ...over,
  }
}

const summary = (over: Row = {}): Row => ({
  followers_now: 12_384,
  followers_start: 12_000,
  views: 412_000,
  likes: 28_700,
  comments: 1932,
  prev_views: 347_400,
  prev_likes: 26_300,
  prev_comments: 2019,
  posts: 14,
  ...over,
})

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://api.test')
  fetchMock.mockImplementation(api)
  vi.stubGlobal('fetch', fetchMock)
  setActingCompany(null)
  ownStatus = 'active'
  hasOwn = true
  db.tables = {
    account: [account('a-own', 'clinicasorriso', 'own'), account('a-rival', 'dra.marina', 'rival')],
    job: [],
    post_with_score: [],
    reddit_post: [],
  }
  db.rpc = { dashboard_summary: () => [summary()] }
  db.rpcCalls = []
  db.filters = []
})

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function renderPage() {
  const user = userEvent.setup()
  render(
    <AppProviders>
      <DashboardPage />
    </AppProviders>,
  )
  await screen.findByRole('heading', { name: 'Dashboard' })
  return user
}

const kpi = (label: string) => screen.findByRole('group', { name: label })

describe('variation', () => {
  it('(cur - prev) / prev em pontos percentuais; nula sem base', () => {
    expect(variation(112, 100)).toBeCloseTo(12)
    expect(variation(null, 100)).toBeNull()
    expect(variation(100, null)).toBeNull()
    expect(variation(100, 0)).toBeNull()
  })
})

describe('Dashboard', () => {
  it('indicador com soma nula mostra "—" e sem variação', async () => {
    db.rpc.dashboard_summary = () => [summary({ likes: null, prev_likes: 26_300 })]
    await renderPage()
    const likes = await kpi('Curtidas no período')
    await waitFor(() => expect(likes).toHaveTextContent('—'))
    expect(likes).not.toHaveTextContent('0')
    expect(likes).not.toHaveTextContent('%')
    // O vizinho com dado segue normal.
    expect(await kpi('Views no período')).toHaveTextContent('412 mil')
  })

  it('variação mostra +12% quando o período anterior tem dado', async () => {
    db.rpc.dashboard_summary = () => [summary({ views: 112_000, prev_views: 100_000 })]
    await renderPage()
    const views = await kpi('Views no período')
    await waitFor(() => expect(views).toHaveTextContent('+12,0%'))
    expect(views).toHaveTextContent('vs. 30 dias anteriores')
  })

  it('coleta inicial mostra "… — 12 de 50"', async () => {
    db.tables.job!.push({
      id: 'j-1',
      kind: 'ingest_account',
      status: 'running',
      progress: 12,
      total: 50,
      account_id: 'a-own',
      created_at: '2026-10-15T10:00:00Z',
      account: { handle: 'clinicasorriso' },
    })
    await renderPage()
    expect(await screen.findByText('Estamos coletando e analisando seus posts — 12 de 50')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Progresso da coleta inicial' })).toHaveAttribute('aria-valuenow', '12')
  })

  it('own not_found mostra o alerta com Corrigir', async () => {
    ownStatus = 'not_found'
    db.tables.account![0] = account('a-own', 'clinicasorriso', 'own', { status: 'not_found' })
    await renderPage()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Não encontramos @clinicasorriso ou a conta é privada')
    expect(within(alert).getByRole('link', { name: 'Corrigir' })).toHaveAttribute('href', '/conexoes')
  })

  it('heatmap pinta de cinza célula com menos de 2 posts', async () => {
    db.rpc.posting_heatmap = () => [
      { dow: 2, bucket: 6, median_score: 3.1, posts: 1 },
      { dow: 4, bucket: 6, median_score: 3.1, posts: 3 },
    ]
    await renderPage()
    const map = await screen.findByRole('group', { name: 'Mapa de calor' })
    const lonely = await within(map).findByLabelText(/^Ter, 18h–21h/)
    expect(lonely).toHaveAttribute('data-level', 'empty')
    expect(lonely).toHaveAccessibleName(/Menos de 2 posts/)
    const busy = within(map).getByLabelText(/^Qui, 18h–21h/)
    expect(busy).not.toHaveAttribute('data-level', 'empty')
    expect(busy).toHaveAccessibleName(/3,1×/)
  })

  it('clicar num rival troca o seletor de conta', async () => {
    db.rpc.rivals_summary = () => [
      {
        account_id: 'a-rival',
        handle: 'dra.marina',
        display_name: null,
        avatar_path: null,
        followers: 48_200,
        followers_growth: 2770,
        posts: 14,
        median_views: 22_400,
      },
    ]
    const user = await renderPage()
    const trigger = screen.getByRole('button', { name: /Conta do dashboard/ })
    expect(trigger).toHaveTextContent('Minha conta')

    const table = await screen.findByRole('table', { name: 'Rivais em resumo' })
    await user.click(await within(table).findByRole('button', { name: '@dra.marina' }))

    await waitFor(() => expect(trigger).toHaveTextContent('@dra.marina'))
    await waitFor(() =>
      expect(db.rpcCalls).toContainEqual(['dashboard_summary', expect.objectContaining({ p_account_id: 'a-rival' })]),
    )
    // Rivais em resumo é da company, sempre com o id dela.
    expect(db.rpcCalls).toContainEqual(['rivals_summary', expect.objectContaining({ p_company_id: 'c-1' })])
  })

  it('sem conta própria mostra "Adicione seu Instagram" → Conexões', async () => {
    hasOwn = false
    db.tables.account = []
    await renderPage()
    expect(await screen.findByRole('heading', { name: 'Adicione seu Instagram' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Adicionar Instagram' })).toHaveAttribute('href', '/conexoes')
    expect(screen.queryByRole('group', { name: 'Views no período' })).not.toBeInTheDocument()
  })

  it('período sem posts: indicadores "—" e "Nenhum post publicado neste período"', async () => {
    db.rpc.dashboard_summary = () => [
      summary({ views: null, likes: null, comments: null, prev_views: null, prev_likes: null, prev_comments: null, posts: 0 }),
    ]
    await renderPage()
    for (const label of ['Views no período', 'Curtidas no período', 'Comentários no período']) {
      const card = await kpi(label)
      await waitFor(() => expect(card).toHaveTextContent('—'))
      expect(card).toHaveTextContent('Sem dados no período')
      expect(card).not.toHaveTextContent('%')
    }
    const chart = await screen.findByRole('region', { name: 'Desempenho dos posts' })
    expect(await within(chart).findByText('Nenhum post publicado neste período')).toBeInTheDocument()
  })

  it('toda leitura de tabela filtra pela company do workspace', async () => {
    await renderPage()
    await screen.findByRole('heading', { name: 'Desempenho dos posts' })
    await waitFor(() => {
      for (const table of ['post_with_score', 'reddit_post', 'account', 'job']) {
        expect(db.filters).toContainEqual([table, 'company_id', 'c-1'])
      }
    })
    expect(db.filters.filter(([, col]) => col === 'company_id').every(([, , v]) => v === 'c-1')).toBe(true)
  })
})
