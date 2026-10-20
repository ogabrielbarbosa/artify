import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), params: new URLSearchParams() }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/biblioteca',
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
  useSearchParams: () => nav.params,
}))

type Row = Record<string, unknown>
/** "Banco" lido pelo Supabase falso: eq/in/lt/gt/order/limit de verdade, para a escolha do dia valer. */
const db = vi.hoisted(() => ({ tables: {} as Record<string, Row[]> }))

vi.mock('../../src/lib/supabase-browser', () => {
  function builder(table: string) {
    const preds: ((r: Row) => boolean)[] = []
    const orders: [string, boolean][] = []
    let max = Infinity
    const b = {
      select: () => b,
      eq: (col: string, v: unknown) => (preds.push((r) => r[col] === v), b),
      in: (col: string, vs: unknown[]) => (preds.push((r) => vs.includes(r[col])), b),
      lt: (col: string, v: string) => (preds.push((r) => String(r[col]) < v), b),
      gt: (col: string, v: string) => (preds.push((r) => String(r[col]) > v), b),
      is: () => b,
      not: () => b,
      or: () => b,
      gte: () => b,
      range: () => b,
      order: (col: string, o?: { ascending?: boolean }) => (orders.push([col, o?.ascending ?? true]), b),
      limit: (n: number) => ((max = n), b),
      then: (resolve: (r: { data: Row[]; error: null; count: number }) => unknown) => {
        const rows = (db.tables[table] ?? [])
          .filter((r) => preds.every((p) => p(r)))
          .sort((x, y) => {
            for (const [col, asc] of orders) {
              const a = String(x[col])
              const c = String(y[col])
              if (a !== c) return (a < c ? -1 : 1) * (asc ? 1 : -1)
            }
            return 0
          })
          .slice(0, max)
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
      channel: () => channel,
      removeChannel: async () => {},
    }),
  }
})

import BibliotecaPage from '../../src/app/(app)/biblioteca/page'
import { AppProviders } from '../../src/components/shell/AppShell'
import { setActingCompany } from '../../src/lib/api'

const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
let niche: string | null = 'Ferramentas de IA para criadores'

async function api(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input))
  const route = `${init?.method ?? 'GET'} ${url.pathname}`
  const body = init?.body ? (JSON.parse(String(init.body)) as Row) : {}
  if (route === 'GET /v1/me') {
    return json(200, {
      user: { id: 'u-1', email: 'ana@estudio.com', name: 'Ana', isPlatformAdmin: false },
      company: { id: 'c-1', name: 'Estúdio Ana', niche },
      actingAsAdmin: false,
      ownAccount: { id: 'a-own', handle: 'ana.cria', status: 'active' },
    })
  }
  if (route === 'POST /v1/research/run') return json(202, { jobId: 'j-new', alreadyRunning: false })
  if (route === 'POST /v1/pipeline') {
    return json(201, { card: { id: 'card-1', title: body.title, format: body.format, status: 'idea' } })
  }
  return json(404, { error: 'not_found' })
}

const callsTo = (method: string, path: string) =>
  fetchMock.mock.calls.filter(([u, i]) => new URL(String(u)).pathname === path && (i?.method ?? 'GET') === method)
const bodyOf = (call: Parameters<typeof fetch>) => JSON.parse(String(call[1]!.body)) as Row

const STATS = { x: { count: 80 }, reddit: { count: 31 }, github: { count: 35 }, web: { count: 10 } }

function run(id: string, date: string, over: Row = {}): Row {
  return {
    id,
    company_id: 'c-1',
    run_date: date,
    created_at: `${date}T07:05:00Z`,
    source_stats: STATS,
    evaluated_count: 156,
    skipped_repeats: 2,
    also_noted: [],
    ...over,
  }
}

function item(id: string, runId: string, over: Row = {}): Row {
  return {
    id,
    company_id: 'c-1',
    run_id: runId,
    source: 'x',
    url: `https://x.com/alguem/status/${id}`,
    title: null,
    author: 'alguem',
    metrics: { likes: 1200 },
    ...over,
  }
}

function idea(id: string, runId: string, rank: number, over: Row = {}): Row {
  return {
    id,
    company_id: 'c-1',
    run_id: runId,
    rank,
    title: `Ideia ${rank}`,
    archetypes: [3],
    decision: 'maybe',
    why: `Porquê ${rank}`,
    angle: `Ângulo ${rank}`,
    item_ids: [],
    ...over,
  }
}

/** Run de hoje (20/10) com 10 ideias; a 1ª tem duas fontes. E uma run anterior, de 18/10. */
function seedToday(over: Row = {}) {
  db.tables.research_run!.push(run('r-18', '2026-10-18'), run('r-20', '2026-10-20', over))
  db.tables.research_item!.push(
    item('it-1', 'r-20', { source: 'github', url: 'https://github.com/fulano/agente', title: 'fulano/agente', metrics: { stars_today: 340, stars: 5200 } }),
    item('it-2', 'r-20', { source: 'x', url: 'https://x.com/fulano/status/1', author: 'fulano', metrics: { likes: 1200 } }),
    item('it-3', 'r-20', { source: 'reddit', url: 'https://www.reddit.com/r/LocalLLaMA/comments/abc/', title: 'Rodei um agente local', metrics: { score: 900, comments: 120 } }),
  )
  db.tables.research_idea!.push(
    idea('i-1', 'r-20', 1, {
      title: 'Dev monta agente que edita vídeo sozinho',
      archetypes: [1, 6],
      decision: 'make',
      why: 'Demo visual forte e repo novo bombando.',
      angle: 'Mostrar o antes e depois em 30 segundos.',
      item_ids: ['it-1', 'it-2'],
    }),
    ...Array.from({ length: 9 }, (_, i) => idea(`i-${i + 2}`, 'r-20', i + 2)),
  )
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true })
  // 20/10, 10h em São Paulo.
  vi.setSystemTime(new Date('2026-10-20T13:00:00Z'))
  vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://api.test')
  fetchMock.mockImplementation(api)
  vi.stubGlobal('fetch', fetchMock)
  setActingCompany(null)
  niche = 'Ferramentas de IA para criadores'
  db.tables = { research_run: [], research_item: [], research_idea: [], job: [], account: [], post: [], post_with_score: [] }
  nav.push.mockReset()
  nav.replace.mockReset()
})

afterEach(() => {
  fetchMock.mockReset()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function renderPage(query = 'aba=pesquisa') {
  nav.params = new URLSearchParams(query)
  const user = userEvent.setup()
  render(
    <AppProviders>
      <BibliotecaPage />
    </AppProviders>,
  )
  await screen.findByRole('heading', { name: 'Biblioteca' })
  return user
}

describe('Pesquisa do dia', () => {
  it('é a primeira aba e a padrão', async () => {
    seedToday()
    await renderPage('')
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Pesquisa do dia', 'Meus posts', 'Perfis de inspiração'])
    expect(screen.getByRole('tab', { name: 'Pesquisa do dia' })).toHaveAttribute('aria-selected', 'true')
    await screen.findByRole('article', { name: /Dev monta agente/ })
  })

  it('cabeçalho com as fontes, as ideias e as repetidas filtradas', async () => {
    seedToday()
    await renderPage()
    expect(await screen.findByText(/^Fontes:/)).toHaveTextContent(
      'Fontes: X 80 · Reddit 31 · GitHub 35 · Notícias 10 → 10 ideias · 2 repetidas filtradas',
    )
    expect(screen.getByText('Hoje')).toBeInTheDocument()
  })

  it('fonte com erro aparece como falhou', async () => {
    seedToday({ source_stats: { ...STATS, x: { count: 0, error: 'timeout' } } })
    await renderPage()
    expect(await screen.findByText(/^Fontes:/)).toHaveTextContent('Fontes: X: falhou · Reddit 31 · GitHub 35 · Notícias 10 → 10 ideias')
  })

  it('cada ideia: número, título, arquétipos, decisão, porquê, ângulo e fontes externas', async () => {
    seedToday()
    await renderPage()
    const card = await screen.findByRole('article', { name: /Dev monta agente/ })
    expect(within(card).getByText('1')).toBeInTheDocument()
    expect(within(card).getByRole('heading', { name: 'Dev monta agente que edita vídeo sozinho' })).toBeInTheDocument()
    expect(within(card).getByText('Alguém construiu X')).toBeInTheDocument()
    expect(within(card).getByText('Nova capacidade')).toBeInTheDocument()
    expect(within(card).getByText('Fazer')).toBeInTheDocument()
    expect(within(card).getByText('Por que é um vídeo')).toBeInTheDocument()
    expect(within(card).getByText('Demo visual forte e repo novo bombando.')).toBeInTheDocument()
    expect(within(card).getByText('Ângulo sugerido')).toBeInTheDocument()
    expect(within(card).getByText('Mostrar o antes e depois em 30 segundos.')).toBeInTheDocument()

    const links = within(card).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://github.com/fulano/agente', 'https://x.com/fulano/status/1'])
    for (const a of links) {
      expect(a).toHaveAttribute('target', '_blank')
      expect(a).toHaveAttribute('rel', 'noopener noreferrer')
    }
    expect(links[0]).toHaveTextContent('fulano/agente')
    expect(links[0]).toHaveTextContent('+340 estrelas hoje')
    expect(links[1]).toHaveTextContent('@fulano')

    const other = screen.getByRole('article', { name: /Ideia 2/ })
    expect(within(other).getByText('Talvez')).toBeInTheDocument()
    expect(within(other).getByText('Ferramenta gratuita')).toBeInTheDocument()
  })

  it('"Também notado" fica recolhido e abre no clique', async () => {
    seedToday({ also_noted: [{ title: 'Novo modelo de imagem', item_ids: ['it-3'], skip_reason: 'Sem demo possível' }] })
    const user = await renderPage()
    const toggle = await screen.findByRole('button', { name: /Também notado/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Novo modelo de imagem')).not.toBeInTheDocument()

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Novo modelo de imagem')).toBeInTheDocument()
    expect(screen.getByText('Sem demo possível')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Rodei um agente local/ })).toHaveAttribute('href', 'https://www.reddit.com/r/LocalLLaMA/comments/abc/')
  })

  it('sem run e sem nicho: pede o nicho em Configurações', async () => {
    niche = null
    await renderPage()
    expect(await screen.findByText('Preencha o nicho em Configurações')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Configurações/ })).toHaveAttribute('href', '/configuracoes')
  })

  it('sem nicho mas com bio na conta própria: pode pesquisar agora', async () => {
    niche = null
    db.tables.account!.push({ id: 'a-own', company_id: 'c-1', kind: 'own', bio: 'Ensino IA para criadores' })
    await renderPage()
    expect(await screen.findByRole('button', { name: 'Pesquisar agora' })).toBeEnabled()
    expect(screen.queryByText('Preencha o nicho em Configurações')).not.toBeInTheDocument()
  })

  it('sem nicho nem bio mas com post próprio analisado: pode pesquisar agora', async () => {
    niche = null
    db.tables.account!.push({ id: 'a-own', company_id: 'c-1', kind: 'own', bio: null })
    db.tables.post!.push({ id: 'p-1', company_id: 'c-1', account_id: 'a-own' })
    await renderPage()
    expect(await screen.findByRole('button', { name: 'Pesquisar agora' })).toBeEnabled()
  })

  it('sem nicho, com conta própria sem bio e sem post analisado: pede o nicho', async () => {
    niche = null
    db.tables.account!.push({ id: 'a-own', company_id: 'c-1', kind: 'own', bio: '  ' })
    await renderPage()
    expect(await screen.findByText('Preencha o nicho em Configurações')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pesquisar agora' })).not.toBeInTheDocument()
  })

  it('sem run com nicho: a primeira pesquisa sai amanhã às 4h', async () => {
    await renderPage()
    expect(await screen.findByText('A primeira pesquisa sai amanhã às 4h — ou pesquise agora')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pesquisar agora' })).toBeEnabled()
  })

  it('run com 0 ideias: nada que valha vídeo hoje', async () => {
    db.tables.research_run!.push(run('r-20', '2026-10-20', { skipped_repeats: 0 }))
    await renderPage()
    expect(await screen.findByText('Nada que valha vídeo hoje')).toBeInTheDocument()
    expect(screen.getByText(/^Fontes:/)).toHaveTextContent('→ 0 ideias')
  })

  it('run com 0 ideias de outro dia: nada que valha vídeo neste dia', async () => {
    db.tables.research_run!.push(run('r-18', '2026-10-18', { skipped_repeats: 0 }))
    await renderPage('aba=pesquisa&dia=2026-10-18')
    expect(await screen.findByText('Nada que valha vídeo neste dia')).toBeInTheDocument()
    expect(screen.queryByText('Nada que valha vídeo hoje')).not.toBeInTheDocument()
  })

  it('hoje sem run: mostra o último dia e diz qual é', async () => {
    db.tables.research_run!.push(run('r-18', '2026-10-18'))
    db.tables.research_idea!.push(idea('i-a', 'r-18', 1, { title: 'Ideia de sábado' }))
    await renderPage()
    await screen.findByRole('article', { name: /Ideia de sábado/ })
    expect(screen.getByText('Ainda não há pesquisa de hoje. Mostrando a de 18 out.')).toBeInTheDocument()
  })

  it('"Pesquisar agora" chama a api e fica em "Pesquisando…"', async () => {
    seedToday()
    const user = await renderPage()
    await user.click(await screen.findByRole('button', { name: 'Pesquisar agora' }))
    await waitFor(() => expect(callsTo('POST', '/v1/research/run')).toHaveLength(1))
    expect(await screen.findByRole('button', { name: 'Pesquisando…' })).toBeDisabled()
  })

  it.each(['queued', 'running'])('job %s: botão desabilitado com "Pesquisando…"', async (status) => {
    seedToday()
    db.tables.job!.push({ id: 'j-1', company_id: 'c-1', kind: 'research_day', status, error: null, created_at: '2026-10-20T12:59:00Z' })
    await renderPage()
    expect(await screen.findByRole('button', { name: 'Pesquisando…' })).toBeDisabled()
  })

  it('job que falhou mostra o erro', async () => {
    seedToday()
    db.tables.job!.push({
      id: 'j-1',
      company_id: 'c-1',
      kind: 'research_day',
      status: 'failed',
      error: 'retries_exhausted: all_sources_failed',
      created_at: '2026-10-20T12:00:00Z',
    })
    await renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('Nenhuma fonte respondeu')
    expect(screen.getByRole('button', { name: 'Pesquisar agora' })).toBeEnabled()
  })

  it('job que falhou por falta de nicho não duplica o aviso do estado vazio', async () => {
    niche = null
    db.tables.job!.push({
      id: 'j-1',
      company_id: 'c-1',
      kind: 'research_day',
      status: 'failed',
      error: 'no_context',
      created_at: '2026-10-20T12:00:00Z',
    })
    await renderPage()
    expect(await screen.findByText('Preencha o nicho em Configurações')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('nunca mostra run, ideia, fonte nem job de outra company', async () => {
    seedToday()
    db.tables.research_run!.push(run('r-other', '2026-10-20', { company_id: 'c-2', created_at: '2026-10-20T09:00:00Z' }))
    db.tables.research_item!.push(item('it-other', 'r-other', { company_id: 'c-2', url: 'https://x.com/outra/status/9' }))
    db.tables.research_idea!.push(idea('i-other', 'r-other', 1, { company_id: 'c-2', title: 'Ideia da outra company', item_ids: ['it-other'] }))
    db.tables.job!.push({
      id: 'j-other',
      company_id: 'c-2',
      kind: 'research_day',
      status: 'running',
      error: null,
      created_at: '2026-10-20T12:59:00Z',
    })
    await renderPage()
    await screen.findByRole('article', { name: /Dev monta agente/ })
    expect(screen.queryByText('Ideia da outra company')).not.toBeInTheDocument()
    expect(screen.getByText(/^Fontes:/)).toHaveTextContent('→ 10 ideias')
    // O job running da outra company não trava o botão.
    expect(screen.getByRole('button', { name: 'Pesquisar agora' })).toBeEnabled()
  })

  it('"Criar card" abre o seletor de rede e formato e leva ao card na pipeline', async () => {
    seedToday()
    const user = await renderPage()
    const card = await screen.findByRole('article', { name: /Dev monta agente/ })
    await user.click(within(card).getByRole('button', { name: 'Criar card' }))

    const dialog = await screen.findByRole('dialog', { name: 'Criar card' })
    expect(within(dialog).getByRole('radio', { name: 'Reel' })).toBeChecked()
    await user.click(within(dialog).getByRole('radio', { name: 'LinkedIn' }))
    await user.click(within(dialog).getByRole('radio', { name: 'Documento' }))
    await user.click(within(dialog).getByRole('button', { name: 'Criar card' }))

    await waitFor(() => expect(callsTo('POST', '/v1/pipeline')).toHaveLength(1))
    expect(bodyOf(callsTo('POST', '/v1/pipeline')[0]!)).toEqual({
      title: 'Dev monta agente que edita vídeo sozinho',
      platform: 'linkedin',
      format: 'document',
      sourceResearchIdeaId: 'i-1',
    })
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/pipeline?card=card-1'))
  })

  it('← → trocam o ?dia= pelos dias vizinhos com run', async () => {
    seedToday()
    db.tables.research_run!.push(run('r-21', '2026-10-21'))
    const user = await renderPage('aba=pesquisa&dia=2026-10-20')
    await screen.findByRole('article', { name: /Dev monta agente/ })

    await user.click(screen.getByRole('button', { name: 'Dia anterior' }))
    expect(nav.replace).toHaveBeenLastCalledWith('/biblioteca?aba=pesquisa&dia=2026-10-18', { scroll: false })
    await user.click(screen.getByRole('button', { name: 'Próximo dia' }))
    expect(nav.replace).toHaveBeenLastCalledWith('/biblioteca?aba=pesquisa&dia=2026-10-21', { scroll: false })
  })

  it('no primeiro dia não há anterior', async () => {
    db.tables.research_run!.push(run('r-18', '2026-10-18'))
    await renderPage('aba=pesquisa&dia=2026-10-18')
    await screen.findByText(/^Fontes:/)
    expect(screen.getByRole('button', { name: 'Dia anterior' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Próximo dia' })).toBeDisabled()
  })
})
