import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({ search: '' }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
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
      gt: () => b,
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

import DashboardPage from '../../src/app/(app)/dashboard/page'
import { AppProviders } from '../../src/components/shell/AppShell'
import { setActingCompany } from '../../src/lib/api'
import { variation } from '../../src/lib/queries/dashboard'
import { saoPauloToday } from '../../src/lib/queries/research'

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
    platform: 'instagram',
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
  nav.search = ''
  ownStatus = 'active'
  hasOwn = true
  db.tables = {
    account: [account('a-own', 'clinicasorriso', 'own'), account('a-rival', 'dra.marina', 'rival')],
    job: [],
    post_with_score: [],
    research_run: [],
    research_idea: [],
    research_item: [],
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

const seedRun = (date = saoPauloToday()) => {
  db.tables.research_run!.push({
    id: 'r-1',
    company_id: 'c-1',
    run_date: date,
    created_at: `${date}T07:05:00Z`,
    source_stats: {},
    evaluated_count: 10,
    skipped_repeats: 0,
    also_noted: [],
  })
  db.tables.research_idea!.push(
    ...[1, 2, 3, 4].map((rank) => ({
      id: `i-${rank}`,
      company_id: 'c-1',
      run_id: 'r-1',
      rank,
      title: `Ideia ${rank}`,
      archetypes: [3],
      decision: 'make',
      why: `Porquê ${rank}`,
      angle: `Ângulo ${rank}`,
      item_ids: [],
    })),
  )
}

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
    const trigger = screen.getByRole('button', { name: /Filtros do dashboard/ })
    expect(trigger).toHaveAccessibleName(/Minha conta/)

    const table = await screen.findByRole('table', { name: 'Perfis de inspiração em resumo' })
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
    seedRun()
    await renderPage()
    await screen.findByRole('heading', { name: 'Desempenho dos posts' })
    await waitFor(() => {
      for (const table of ['post_with_score', 'research_run', 'research_idea', 'account', 'job']) {
        expect(db.filters).toContainEqual([table, 'company_id', 'c-1'])
      }
    })
    expect(db.filters.filter(([, col]) => col === 'company_id').every(([, , v]) => v === 'c-1')).toBe(true)
  })

  describe('Pesquisa do dia', () => {
    it('mostra as 3 primeiras ideias de hoje e leva à aba da Biblioteca', async () => {
      seedRun()
      await renderPage()
      const panel = await screen.findByRole('region', { name: 'Pesquisa do dia' })
      expect(await within(panel).findByText('Ideia 1')).toBeInTheDocument()
      expect(within(panel).getByText('Ideia 2')).toBeInTheDocument()
      expect(within(panel).getByText('Ideia 3')).toBeInTheDocument()
      expect(within(panel).queryByText('Ideia 4')).not.toBeInTheDocument()
      expect(within(panel).getByRole('link', { name: /Ver todos/ })).toHaveAttribute('href', '/biblioteca?aba=pesquisa')
      expect(screen.queryByRole('region', { name: 'Reddit hoje' })).not.toBeInTheDocument()
    })

    it('sem pesquisa: estado vazio', async () => {
      await renderPage()
      const panel = await screen.findByRole('region', { name: 'Pesquisa do dia' })
      expect(await within(panel).findByText('Nenhuma pesquisa ainda')).toBeInTheDocument()
    })

    it('sem a de hoje, diz de qual dia são as ideias', async () => {
      seedRun('2026-10-01')
      await renderPage()
      const panel = await screen.findByRole('region', { name: 'Pesquisa do dia' })
      expect(await within(panel).findByText('Ideia 1')).toBeInTheDocument()
      expect(within(panel).getByText(/Ainda não há pesquisa de hoje/)).toBeInTheDocument()
    })
  })

  describe('por rede', () => {
    const linkedinAccounts = () => [
      account('a-own', 'clinicasorriso', 'own', { creator_id: 'cr-own' }),
      account('a-own-li', 'clinica-sorriso', 'own', {
        platform: 'linkedin',
        creator_id: 'cr-own',
        snapshots: [{ followers: 800, captured_at: '2026-10-14T12:00:00Z' }],
      }),
      account('a-rival', 'dra.marina', 'rival'),
    ]

    it('rede=linkedin chama as funções com p_platform e mostra Engajamento no lugar de Views', async () => {
      nav.search = 'rede=linkedin'
      db.tables.account = linkedinAccounts()
      db.rpc.dashboard_summary = () => [summary({ views: null, prev_views: null, likes: 300, comments: 50, shares: 10, prev_likes: 200, prev_comments: 50, prev_shares: 0 })]
      await renderPage()
      await waitFor(() => {
        for (const fn of ['dashboard_summary', 'followers_daily', 'posting_heatmap', 'rivals_summary']) {
          expect(db.rpcCalls).toContainEqual([fn, expect.objectContaining({ p_platform: 'linkedin' })])
        }
      })
      const eng = await kpi('Engajamento no período')
      await waitFor(() => expect(eng).toHaveTextContent('430'))
      expect(screen.queryByRole('group', { name: 'Views no período' })).not.toBeInTheDocument()
      expect(screen.getAllByRole('group', { name: /^Seguidores/ })).toHaveLength(1)
      // curtidas + 2 comentários + 3 compartilhamentos: 300 + 100 + 30
      expect(eng).toHaveTextContent('+43,3%')
    })

    it('rede escolhida sem conta própria nela mostra o convite para conectar, sem usar a conta de outra rede', async () => {
      nav.search = 'rede=linkedin'
      await renderPage()
      expect(await screen.findByRole('heading', { name: 'Conecte seu LinkedIn' })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Conectar LinkedIn' })).toHaveAttribute('href', '/conexoes')
      expect(screen.queryByRole('group', { name: 'Seguidores' })).not.toBeInTheDocument()
      expect(db.rpcCalls.filter(([fn]) => fn === 'dashboard_summary')).toHaveLength(0)
    })

    it('rede=instagram sem Instagram próprio mostra "Adicione seu Instagram"', async () => {
      nav.search = 'rede=instagram'
      db.tables.account = [account('a-own-li', 'clinica-sorriso', 'own', { platform: 'linkedin' })]
      await renderPage()
      expect(await screen.findByRole('heading', { name: 'Adicione seu Instagram' })).toBeInTheDocument()
      expect(db.rpcCalls.filter(([fn]) => fn === 'dashboard_summary')).toHaveLength(0)
    })

    it('em Todas, contas e rivais levam o ícone da rede; com rede escolhida não', async () => {
      db.tables.account = [...linkedinAccounts(), account('a-rival-li', 'marina-li', 'rival', { platform: 'linkedin' })]
      db.rpc.rivals_summary = () => [
        { account_id: 'a-rival', handle: 'dra.marina', followers: 1, followers_growth: 0, posts: 1, platform: 'instagram', score_metric: 'views', median_score_metric: 5 },
        { account_id: 'a-rival-li', handle: 'marina-li', followers: 1, followers_growth: 0, posts: 1, platform: 'linkedin', score_metric: 'engagement', median_score_metric: 7 },
      ]
      await renderPage()
      const table = await screen.findByRole('table', { name: 'Perfis de inspiração em resumo' })
      const li = await within(table).findByRole('button', { name: '@marina-li' })
      expect(li.querySelector('[data-platform="linkedin"]')).not.toBeNull()
      expect(within(table).getByRole('button', { name: '@dra.marina' }).querySelector('[data-platform="instagram"]')).not.toBeNull()
      expect(within(table).getByRole('columnheader', { name: 'Mediana de views ou engajamento' })).toBeInTheDocument()
    })

    it('Todas com duas redes mostra um cartão de audiência por rede e o total', async () => {
      db.tables.account = linkedinAccounts()
      db.rpc.dashboard_summary = (args) => [
        summary(
          args.p_platform === 'linkedin'
            ? { followers_now: 800, followers_start: 700 }
            : args.p_platform === 'instagram'
              ? { followers_now: 12_000, followers_start: 11_000 }
              : { followers_now: 12_800, followers_start: 11_700 },
        ),
      ]
      await renderPage()
      const ig = await screen.findByRole('group', { name: 'Seguidores · Instagram' })
      const li = await screen.findByRole('group', { name: 'Seguidores · LinkedIn' })
      const total = await screen.findByRole('group', { name: 'Seguidores · Total' })
      await waitFor(() => expect(ig).toHaveTextContent('12 mil'))
      await waitFor(() => expect(li).toHaveTextContent('800'))
      await waitFor(() => expect(total).toHaveTextContent('12,8 mil'))
      expect(db.rpcCalls).toContainEqual(['dashboard_summary', expect.objectContaining({ p_platform: null })])
    })

    it('rede=instagram filtra os rivais e os posts', async () => {
      nav.search = 'rede=instagram'
      db.tables.account = linkedinAccounts()
      await renderPage()
      await waitFor(() =>
        expect(db.rpcCalls).toContainEqual(['rivals_summary', expect.objectContaining({ p_platform: 'instagram' })]),
      )
      await waitFor(() => expect(db.filters).toContainEqual(['post_with_score', 'platform', 'instagram']))
    })
  })
})
