import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Component, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))
vi.mock('next/navigation', () => ({
  usePathname: () => '/biblioteca/post/x',
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  notFound: nav.notFound,
}))

// O gráfico (Recharts) não mede nada no jsdom; aqui só importa o resto da tela.
vi.mock('../../src/components/library/SnapshotChart', () => ({
  SnapshotChart: () => <div data-testid="snapshot-chart" />,
}))

type Row = Record<string, unknown>
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  filters: [] as [string, string, unknown][],
  rpc: {} as Record<string, Row[]>,
}))

vi.mock('../../src/lib/supabase-browser', () => {
  function builder(table: string) {
    const preds: ((r: Row) => boolean)[] = []
    const b = {
      select: () => b,
      eq: (col: string, value: unknown) => {
        db.filters.push([table, col, value])
        preds.push((r) => r[col] === value)
        return b
      },
      not: () => b,
      or: () => b,
      lt: () => b,
      order: () => b,
      limit: () => b,
      then: (resolve: (r: { data: Row[]; error: null }) => unknown) => {
        const rows = (db.tables[table] ?? []).filter((r) => preds.every((p) => p(r)))
        return Promise.resolve({ data: rows, error: null }).then(resolve)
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
      rpc: async (name: string) => ({ data: db.rpc[name] ?? [], error: null }),
      channel: () => channel,
      removeChannel: async () => {},
    }),
  }
})

import { PostDetail } from '../../src/components/library/PostDetail'
import { AppProviders } from '../../src/components/shell/AppShell'
import { setActingCompany } from '../../src/lib/api'

/** Faz o papel do limite de not-found do Next. */
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <p>404</p> : this.props.children
  }
}

const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const POST_ID = '0b9f6a52-3c1e-4d7a-9a51-6f3f2c1d8e01'
const OTHER_ID = '0b9f6a52-3c1e-4d7a-9a51-6f3f2c1d8e02'
const TRANSCRIPT = 'Se o seu clareamento dói, alguém fez errado. Eu sou a Dra. Marina.'

function analysis(over: Row = {}): Row {
  return {
    id: 'an-1',
    created_at: '2026-10-14T14:40:00Z',
    model: 'gemini-2.5-pro',
    transcript: TRANSCRIPT,
    slides: null,
    spoken_hook: 'Se o seu clareamento dói, alguém fez errado.',
    hook_framework: 'Se X dói, alguém fez Y',
    hook_structure: 'Contrarian',
    text_hook: 'CLAREAMENTO NÃO DEVERIA DOER',
    visual_hook_graphic: 'Texto grande centralizado',
    visual_hook_movement: 'Corte seco aos 2 s',
    visual_hook_layout: 'Rosto no centro',
    visual_format: 'Talking Head',
    audio_hook_structure: 'Só voz',
    audio_hook_specifics: 'Tom de alerta',
    topic: 'Sensibilidade no clareamento',
    topic_summary: 'Explica que dor no clareamento é sinal de protocolo mal feito.',
    content_structure: 'Problem/Solution',
    cta: 'Comente DOR',
    ...over,
  }
}

function post(over: Row = {}): Row {
  return {
    id: POST_ID,
    company_id: 'c-1',
    account_id: 'a-1',
    format: 'reel',
    posted_at: '2026-10-07T12:12:00Z',
    views: 312_500,
    likes: 18_400,
    comments: 1204,
    shares: 2310,
    duration_seconds: 38,
    thumbnail_url: null,
    url: 'https://www.instagram.com/reel/abc/',
    caption: 'Clareamento NÃO precisa doer #dentista',
    is_pinned: true,
    metrics_updated_at: '2026-10-15T11:48:00Z',
    analysis_status: 'done',
    analysis_error: null,
    outlier_tier: 'viral',
    outlier_score: '5.2',
    baseline_median: '60100',
    account: { handle: 'dra.marinaodonto', avatar_path: null, kind: 'rival' },
    snapshots: [],
    analysis: [analysis()],
    ...over,
  }
}

async function api(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input))
  const route = `${init?.method ?? 'GET'} ${url.pathname}`
  const body = init?.body ? (JSON.parse(String(init.body)) as Row) : {}
  if (route === 'GET /v1/me') {
    return json(200, {
      user: { id: 'u-1', email: 'ana@clinica.com', name: 'Ana', isPlatformAdmin: false },
      company: { id: 'c-1', name: 'Clínica Sorriso', niche: null },
      actingAsAdmin: false,
      ownAccount: { id: 'a-own', handle: 'clinicasorriso', status: 'active' },
    })
  }
  if (route === 'POST /v1/posts/reanalyze') {
    return json(202, { jobIds: (body.postIds as string[]).map((_, i) => `j-${i}`) })
  }
  if (route === 'POST /v1/posts/delete') return json(200, { deleted: (body.postIds as string[]).length })
  if (route === 'POST /v1/pipeline') {
    return json(201, { card: { id: 'card-1', title: body.title, format: body.format, status: 'idea' } })
  }
  return json(404, { error: 'not_found' })
}

const callsTo = (method: string, path: string) =>
  fetchMock.mock.calls.filter(([u, i]) => new URL(String(u)).pathname === path && (i?.method ?? 'GET') === method)
const bodyOf = (call: Parameters<typeof fetch>) => JSON.parse(String(call[1]!.body)) as Row

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://api.test')
  fetchMock.mockImplementation(api)
  vi.stubGlobal('fetch', fetchMock)
  setActingCompany(null)
  db.tables = { post_with_score: [], post: [], job: [] }
  db.filters = []
  db.rpc = {}
  nav.push.mockReset()
  nav.replace.mockReset()
  nav.notFound.mockClear()
})

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function renderDetail(row: Row) {
  db.tables.post_with_score!.push(row)
  const user = userEvent.setup()
  render(
    <AppProviders>
      <PostDetail id={String(row.id)} />
    </AppProviders>,
  )
  await screen.findByRole('heading', { name: 'Detalhe do post' })
  await screen.findByText('@dra.marinaodonto', { selector: 'h2' })
  return user
}

describe('Detalhe do post', () => {
  it('mostra a curva de crescimento contra a conta', async () => {
    db.rpc.post_growth = [1, 3, 7, 14, 28].map((day) => ({
      post_id: POST_ID,
      day,
      reached: day <= 7,
      captured_at: day === 1 ? '2026-10-08T07:00:00Z' : null,
      value: day === 1 ? 12_300 : null,
    }))
    db.rpc.post_growth_baseline = [{ day: 1, baseline_median: 6150, posts: 5 }]
    await renderDetail(post())
    const region = await screen.findByRole('region', { name: 'Curva de crescimento' })
    expect(await within(region).findByText('12,3 mil')).toBeInTheDocument()
    expect(within(region).getByText('2x')).toBeInTheDocument()
    expect(within(region).getAllByText('sem coleta')).toHaveLength(2)
    expect(within(region).getAllByText('ainda não')).toHaveLength(2)
  })

  it('C2: com snapshot oficial mostra as métricas oficiais; sem ele, não', async () => {
    await renderDetail(
      post({
        snapshots: [
          { captured_at: '2026-10-09T10:00:00Z', views: 9000, likes: 1, comments: 1, shares: 95, source: 'official', reach: 8100,
            saves: 312, reposts: 3, follows: null, profile_visits: null, avg_watch_ms: 7412, total_watch_ms: 1000, skip_rate: 38.5 },
        ],
      }),
    )
    const region = await screen.findByRole('region', { name: 'Métricas oficiais' })
    expect(within(region).getByText('7,4 s')).toBeInTheDocument()
  })

  it('C2: sem snapshot oficial não há o bloco', async () => {
    await renderDetail(post())
    expect(screen.queryByRole('region', { name: 'Métricas oficiais' })).toBeNull()
  })

  it('reel mostra transcrição com copiar e seções de hook visual e áudio', async () => {
    const user = await renderDetail(post())
    expect(screen.getByRole('heading', { name: 'Transcrição' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Hook visual' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Hook de áudio' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Slides' })).not.toBeInTheDocument()
    // Valores fechados da análise aparecem em português.
    expect(screen.getByText('Falando para a câmera')).toBeInTheDocument()
    // A query lê a company do workspace explicitamente.
    expect(db.filters).toContainEqual(['post_with_score', 'company_id', 'c-1'])

    await user.click(screen.getByRole('button', { name: 'Copiar' }))
    expect(await navigator.clipboard.readText()).toBe(TRANSCRIPT)
    expect(await screen.findByRole('button', { name: 'Copiado' })).toBeInTheDocument()
    expect(screen.getByText(/Modelo: gemini-2\.5-pro/)).toBeInTheDocument()
  })

  it('carrossel mostra a lista de slides e não mostra transcrição', async () => {
    await renderDetail(
      post({
        format: 'carousel',
        duration_seconds: null,
        analysis: [
          analysis({
            transcript: null,
            spoken_hook: null,
            text_hook: null,
            visual_format: null,
            slides: [
              { index: 1, text: 'Clareamento dói?', role: 'hook' },
              { index: 2, text: 'O protocolo certo', role: 'body' },
              { index: 3, text: 'Comente DOR', role: 'cta' },
            ],
          }),
        ],
      }),
    )
    const slides = screen.getByRole('list', { name: 'Slides' })
    const items = within(slides).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(within(items[0]!).getByText('Gancho')).toBeInTheDocument()
    expect(within(items[0]!).getByText('Clareamento dói?')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Transcrição' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Hook visual' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Hook de áudio' })).not.toBeInTheDocument()
    // Hook do carrossel: framework + texto do slide 1.
    const hook = screen.getByRole('region', { name: 'Hook' })
    expect(within(hook).getByText('Clareamento dói?')).toBeInTheDocument()
    // Duração só em Reel.
    expect(screen.queryByText(/Duração/)).not.toBeInTheDocument()
  })

  it('falhou mostra o erro e Reanalisar', async () => {
    const user = await renderDetail(
      post({ analysis_status: 'failed', analysis_error: 'download_failed: HTTP 403', analysis: [] }),
    )
    const alert = screen.getByRole('alert')
    expect(within(alert).getByText(/Não deu para baixar a mídia/)).toBeInTheDocument()
    await user.click(within(alert).getByRole('button', { name: 'Reanalisar' }))
    await waitFor(() => expect(callsTo('POST', '/v1/posts/reanalyze')).toHaveLength(1))
    expect(bodyOf(callsTo('POST', '/v1/posts/reanalyze')[0]!)).toEqual({ postIds: [POST_ID] })
  })

  it('outlier sem base mostra "Sem base" e a dica', async () => {
    await renderDetail(post({ outlier_tier: null, outlier_score: null, baseline_median: null }))
    const panel = screen.getByRole('region', { name: 'Desempenho' })
    expect(within(panel).getByText('Sem base')).toBeInTheDocument()
    expect(within(panel).getByText('Precisamos de pelo menos 5 posts anteriores desta conta')).toBeInTheDocument()
    expect(within(panel).queryByText(/× a mediana/)).not.toBeInTheDocument()
  })

  it('criar card navega para /pipeline?card=<id>', async () => {
    const user = await renderDetail(post())
    await user.click(screen.getByRole('button', { name: 'Criar card a partir deste post' }))
    await waitFor(() => expect(callsTo('POST', '/v1/pipeline')).toHaveLength(1))
    expect(bodyOf(callsTo('POST', '/v1/pipeline')[0]!)).toEqual({
      platform: 'instagram',
      sourcePostId: POST_ID,
      title: 'Sensibilidade no clareamento',
      format: 'reel',
    })
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/pipeline?card=card-1'))
  })

  it('criar card de carrossel sem tema usa o começo da legenda e formato carrossel', async () => {
    const caption = 'a'.repeat(120)
    const user = await renderDetail(post({ format: 'image', caption, analysis: [analysis({ topic: null })] }))
    await user.click(screen.getByRole('button', { name: 'Criar card a partir deste post' }))
    await waitFor(() => expect(callsTo('POST', '/v1/pipeline')).toHaveLength(1))
    expect(bodyOf(callsTo('POST', '/v1/pipeline')[0]!)).toEqual({
      platform: 'instagram',
      sourcePostId: POST_ID,
      title: 'a'.repeat(80),
      format: 'carousel',
    })
  })

  it('apagar pede confirmação e volta para a Biblioteca', async () => {
    const user = await renderDetail(post())
    await user.click(screen.getByRole('button', { name: 'Apagar' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Apagar post' }))
    await waitFor(() => expect(callsTo('POST', '/v1/posts/delete')).toHaveLength(1))
    expect(bodyOf(callsTo('POST', '/v1/posts/delete')[0]!)).toEqual({ postIds: [POST_ID] })
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/biblioteca?aba=inspiracao'))
    expect(nav.notFound).not.toHaveBeenCalled()
  })

  it('post inexistente ou de outra company → notFound()', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    db.tables.post_with_score!.push(post({ id: OTHER_ID, company_id: 'c-2' }))
    render(
      <AppProviders>
        <Boundary>
          <PostDetail id={OTHER_ID} />
        </Boundary>
      </AppProviders>,
    )
    await waitFor(() => expect(nav.notFound).toHaveBeenCalled())
    expect(await screen.findByText('404')).toBeInTheDocument()
    error.mockRestore()
  })
})
