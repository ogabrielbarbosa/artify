import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), params: new URLSearchParams() }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/biblioteca',
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
  useSearchParams: () => nav.params,
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
vi.mock('../../src/components/library/SnapshotChart', () => ({
  SnapshotChart: () => <div data-testid="snapshot-chart" />,
}))

type Row = Record<string, unknown>
const db = vi.hoisted(() => ({ tables: {} as Record<string, Row[]>, filters: [] as [string, string, unknown][] }))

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
      is: () => b,
      or: (expr: string) => {
        db.filters.push([table, 'or', expr])
        return b
      },
      not: (col: string, op: string, value: unknown) => {
        db.filters.push([table, `not:${col}`, [op, value]])
        return b
      },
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
      channel: () => channel,
      removeChannel: async () => {},
    }),
  }
})

import BasePage from '../../src/app/(app)/base/page'
import BibliotecaPage from '../../src/app/(app)/biblioteca/page'
import { PostDetail } from '../../src/components/library/PostDetail'
import { AppProviders } from '../../src/components/shell/AppShell'
import { setActingCompany } from '../../src/lib/api'

const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const LONG_TEXT = `Parei de postar todo dia.\nE meu alcance triplicou.\n\n${'Aprendi que consistência sem estratégia é ruído. '.repeat(12)}\nFim do texto.`

let seq = 0
function post(handle: string, platform: 'instagram' | 'linkedin', over: Row = {}): Row {
  seq += 1
  return {
    id: `0b9f6a52-3c1e-4d7a-9a51-6f3f2c1d8e0${seq}`,
    company_id: 'c-1',
    account_id: `a-${handle}`,
    platform,
    format: platform === 'linkedin' ? 'text' : 'reel',
    posted_at: '2026-10-14T12:00:00Z',
    views: platform === 'linkedin' ? null : 312_000,
    likes: 480,
    comments: 64,
    shares: 12,
    duration_seconds: null,
    thumbnail_url: null,
    url: `https://www.${platform}.com/p/${seq}/`,
    caption: LONG_TEXT,
    is_pinned: false,
    metrics_updated_at: null,
    analysis_status: 'done',
    analysis_error: null,
    outlier_tier: 'hit',
    outlier_score: 2.8,
    baseline_median: 100,
    score_metric: platform === 'linkedin' ? 'engagement' : 'views',
    platform_data: {},
    account: { handle, avatar_path: null, kind: 'own' },
    snapshots: [],
    analysis: [],
    ...over,
  }
}

function analysis(over: Row = {}): Row {
  return {
    id: 'an-1',
    created_at: '2026-10-14T14:40:00Z',
    model: 'gemini-2.5-pro',
    transcript: null,
    slides: null,
    spoken_hook: null,
    hook_framework: 'Confissão + resultado',
    hook_structure: 'Contrarian',
    text_hook: 'Parei de postar todo dia.',
    visual_hook_graphic: null,
    visual_hook_movement: null,
    visual_hook_layout: null,
    visual_format: null,
    audio_hook_structure: null,
    audio_hook_specifics: null,
    topic: 'Consistência x estratégia',
    topic_summary: 'Postar menos, com mais método.',
    content_structure: 'Problem/Solution',
    cta: 'Conta aqui o que mudou para você',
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
  if (route === 'POST /v1/posts/analyze') {
    return /linkedin\.com|instagram\.com/.test(String(body.url)) ? json(202, { jobId: 'j-1' }) : json(400, { error: 'invalid_url' })
  }
  if (route === 'GET /v1/posts/search') return json(200, { hits: [] })
  return json(404, { error: 'not_found' })
}

const callsTo = (method: string, path: string) =>
  fetchMock.mock.calls.filter(([u, i]) => new URL(String(u)).pathname === path && (i?.method ?? 'GET') === method)

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://api.test')
  fetchMock.mockImplementation(api)
  vi.stubGlobal('fetch', fetchMock)
  setActingCompany(null)
  seq = 0
  db.tables = { post_with_score: [], post: [], job: [], account: [] }
  db.filters = []
  nav.push.mockReset()
  nav.replace.mockReset()
  nav.params = new URLSearchParams()
  try {
    sessionStorage.clear()
  } catch {}
})

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function renderPage(query = '') {
  nav.params = new URLSearchParams(query)
  // Meus posts é a /biblioteca; o resto (Pesquisa do dia, Conteúdos dos perfis) é a /base.
  const mine = nav.params.get('aba') === 'meus'
  const user = userEvent.setup()
  render(
    <AppProviders>
      {mine ? <BibliotecaPage /> : <BasePage />}
    </AppProviders>,
  )
  await screen.findByRole('heading', { name: mine ? 'Meus posts' : 'Base de conhecimento' })
  return user
}

describe('Biblioteca com LinkedIn', () => {
  it('rede=linkedin filtra a consulta e oferece Texto, Imagem, Documento e Vídeo', async () => {
    db.tables.post_with_score!.push(post('ana', 'linkedin'), post('ana', 'instagram'))
    const user = await renderPage('rede=linkedin&aba=meus')

    await screen.findAllByRole('article')
    expect(db.filters).toContainEqual(['post_with_score', 'platform', 'linkedin'])
    expect(screen.getAllByRole('article')).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: /Filtros/ }))
    const formats = within(await screen.findByRole('region', { name: 'Formato' })).getAllByRole('button')
    expect(formats.map((i) => i.textContent)).toEqual(['Texto', 'Imagem', 'Documento', 'Vídeo'])
  })

  it('em Todas (sem rede) os formatos são os de todas as redes e não filtra por plataforma', async () => {
    db.tables.post_with_score!.push(post('ana', 'linkedin'))
    const user = await renderPage('aba=meus')
    await screen.findAllByRole('article')
    expect(db.filters.some(([, col]) => col === 'platform')).toBe(false)

    await user.click(screen.getByRole('button', { name: /Filtros/ }))
    const formats = within(await screen.findByRole('region', { name: 'Formato' })).getAllByRole('button')
    expect(formats.map((i) => i.textContent)).toEqual(['Reel', 'Carrossel', 'Imagem', 'Texto', 'Documento', 'Vídeo'])
    // Com uma rede só na company, o popover não oferece Rede.
    expect(screen.queryByRole('radiogroup', { name: 'Rede' })).not.toBeInTheDocument()
  })

  it('com duas redes a rede é escolhida no popover; trocar tira formatos que a rede não tem', async () => {
    db.tables.account!.push(
      { id: 'a-ana', platform: 'linkedin', kind: 'own', handle: 'ana', snapshots: [], jobs: [], posts: [{ count: 1 }] },
      { id: 'a-ig', platform: 'instagram', kind: 'own', handle: 'ana.ig', snapshots: [], jobs: [], posts: [{ count: 1 }] },
    )
    db.tables.post_with_score!.push(post('ana', 'linkedin'))
    const user = await renderPage('aba=meus&formato=reel,image')

    await user.click(await screen.findByRole('button', { name: /Filtros/ }))
    const rede = await screen.findByRole('radiogroup', { name: 'Rede' })
    expect(within(rede).getByRole('radio', { name: 'Todas' })).toBeChecked()
    await user.click(within(rede).getByRole('radio', { name: 'LinkedIn' }))
    await user.click(screen.getByRole('button', { name: 'Aplicar' }))
    expect(nav.replace).toHaveBeenLastCalledWith('/biblioteca?rede=linkedin&formato=image', { scroll: false })
  })

  it('em Todas com duas redes o card mostra o ícone da rede; o link do post leva ?rede=', async () => {
    db.tables.account!.push(
      { id: 'a-ana', platform: 'linkedin', kind: 'own', handle: 'ana', snapshots: [], jobs: [], posts: [{ count: 1 }] },
      { id: 'a-ig', platform: 'instagram', kind: 'own', handle: 'ana.ig', snapshots: [], jobs: [], posts: [{ count: 1 }] },
    )
    db.tables.post_with_score!.push(post('ana', 'linkedin'), post('ana.ig', 'instagram'))
    await renderPage('aba=meus')

    const cards = await screen.findAllByRole('article')
    await waitFor(() => expect(document.querySelector('[data-platform="linkedin"]')).not.toBeNull())
    expect(cards).toHaveLength(2)
    expect(document.querySelector('[data-platform="instagram"]')).not.toBeNull()
  })

  it('com rede=linkedin o link do post e a query de volta guardam a rede', async () => {
    db.tables.post_with_score!.push(post('ana', 'linkedin'))
    await renderPage('rede=linkedin&aba=meus')
    const card = await screen.findByRole('article')
    const link = within(card).getByRole('link', { name: /in\/ana/ })
    expect(link).toHaveAttribute('href', '/biblioteca/post/0b9f6a52-3c1e-4d7a-9a51-6f3f2c1d8e01?rede=linkedin')
    expect(sessionStorage.getItem('biblioteca:href')).toContain('rede=linkedin')
  })

  it('a busca semântica manda a rede para a API', async () => {
    await renderPage('rede=linkedin&aba=meus&q=gancho')
    await waitFor(() => expect(callsTo('GET', '/v1/posts/search')).toHaveLength(1))
    const url = new URL(String(callsTo('GET', '/v1/posts/search')[0]![0]))
    expect(url.searchParams.get('platform')).toBe('linkedin')
    expect(url.searchParams.get('q')).toBe('gancho')
  })

  it('tabela na rede LinkedIn não tem a coluna Views', async () => {
    db.tables.post_with_score!.push(post('ana', 'linkedin'))
    await renderPage('rede=linkedin&aba=meus&vista=tabela')
    const table = await screen.findByRole('table')
    expect(within(table).queryByRole('columnheader', { name: 'Views' })).not.toBeInTheDocument()
    expect(within(table).getByRole('columnheader', { name: 'Curtidas' })).toBeInTheDocument()
  })

  it('analisar link aceita o LinkedIn e o texto de ajuda cita as duas redes', async () => {
    const user = await renderPage('aba=inspiracao&rede=linkedin')
    expect(screen.queryByLabelText('Analisar link')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Colar link para analisar' }))
    const input = screen.getByLabelText('Analisar link')
    expect(input).toHaveFocus()
    expect(input).toHaveAttribute('placeholder', expect.stringMatching(/Instagram ou do LinkedIn/))
    await user.type(input, 'https://www.linkedin.com/posts/ana_ideia-activity-123')
    await user.click(screen.getByRole('button', { name: 'Analisar' }))
    await waitFor(() => expect(callsTo('POST', '/v1/posts/analyze')).toHaveLength(1))

    // Enviado, o campo volta a ser o botão, girando enquanto o link é analisado.
    const busy = await screen.findByRole('button', { name: /Analisando 1 link/ })
    expect(screen.queryByLabelText('Analisar link')).not.toBeInTheDocument()
    await user.click(busy)
    await user.type(screen.getByLabelText('Analisar link'), 'https://example.com/foo')
    await user.click(screen.getByRole('button', { name: 'Analisar' }))
    expect(await screen.findByText('Esse link não parece um post do Instagram ou do LinkedIn')).toBeInTheDocument()
  })
})

describe('Detalhe de post do LinkedIn', () => {
  async function renderDetail(row: Row, query = 'rede=linkedin') {
    nav.params = new URLSearchParams(query)
    db.tables.post_with_score!.push(row)
    render(
      <AppProviders>
        <PostDetail id={String(row.id)} />
      </AppProviders>,
    )
    await screen.findByRole('heading', { name: 'Detalhe do post' })
    await screen.findByRole('heading', { level: 2, name: /ana/ })
  }

  it('post de texto mostra o texto inteiro, o gancho antes do ver mais e Abrir no LinkedIn', async () => {
    await renderDetail(post('ana', 'linkedin', { analysis: [analysis()] }))

    const text = screen.getByRole('region', { name: 'Texto do post' })
    expect(text.textContent).toContain('Fim do texto.')
    expect(text.textContent).toContain('Parei de postar todo dia.')

    const hook = screen.getByRole('region', { name: 'Gancho (antes do ver mais)' })
    expect(within(hook).getByText(/Parei de postar todo dia\./)).toBeInTheDocument()
    expect(within(hook).getByText('Confissão + resultado')).toBeInTheDocument()

    const content = screen.getByRole('region', { name: 'Conteúdo' })
    expect(within(content).getByText('Conta aqui o que mudou para você')).toBeInTheDocument()

    expect(screen.queryByRole('heading', { name: 'Transcrição' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Hook visual' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Slides' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Abrir no LinkedIn/ })).toHaveAttribute('href', 'https://www.linkedin.com/p/1/')
    // O score do LinkedIn é por engajamento.
    expect(screen.getByRole('region', { name: 'Desempenho' })).toBeInTheDocument()
  })

  it('análise pelo caminho de texto (vídeo sem URL) usa o layout de texto, sem seções vazias', async () => {
    await renderDetail(
      post('ana', 'linkedin', {
        format: 'video',
        platform_data: { video_unavailable: true },
        analysis: [analysis()],
      }),
    )
    expect(screen.getByRole('region', { name: 'Gancho (antes do ver mais)' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Transcrição' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Hook visual' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Hook de áudio' })).not.toBeInTheDocument()
  })

  it('documento mostra os slides; o caminho de volta mantém a rede', async () => {
    await renderDetail(
      post('ana', 'linkedin', {
        format: 'document',
        platform_data: { document_title: 'Guia de hooks', page_count: 3 },
        analysis: [analysis({ slides: [{ index: 1, text: 'Guia de hooks', role: 'hook' }] })],
      }),
    )
    expect(screen.getByRole('list', { name: 'Slides' })).toBeInTheDocument()
    const back = screen.getByRole('link', { name: 'Meus posts' })
    expect(back.getAttribute('href')).toContain('rede=linkedin')
  })

  it('a mídia vem abaixo do texto e a base do histograma só conta posts com engajamento', async () => {
    await renderDetail(post('ana', 'linkedin', { format: 'image', thumbnail_url: 'https://img.test/a.jpg', analysis: [analysis()] }))
    const text = screen.getByRole('region', { name: 'Texto do post' })
    const cover = screen.getByRole('link', { name: /Abrir o post de in\/ana no LinkedIn/ })
    expect(text.compareDocumentPosition(cover) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(db.filters).toContainEqual(['post', 'or', 'likes.not.is.null,comments.not.is.null,shares.not.is.null'])
  })

  it('no Instagram a base do histograma exige views', async () => {
    await renderDetail(post('ana', 'instagram', { analysis: [analysis()] }), '')
    expect(db.filters).toContainEqual(['post', 'not:views', ['is', null]])
  })
})
