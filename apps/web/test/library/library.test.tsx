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
/** "Banco" lido pelo Supabase falso. */
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  filters: [] as [string, string, unknown][],
}))

vi.mock('../../src/lib/supabase-browser', () => {
  /** `account.kind` → r.account.kind */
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

import BibliotecaPage from '../../src/app/(app)/biblioteca/page'
import { AppProviders } from '../../src/components/shell/AppShell'
import { setActingCompany } from '../../src/lib/api'

const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let seq = 0
function post(handle: string, kind: string, over: Row = {}): Row {
  seq += 1
  return {
    id: `p-${seq}`,
    account_id: `a-${handle}`,
    format: 'reel',
    posted_at: '2026-10-14T12:00:00Z',
    views: 312_000,
    likes: 18_400,
    comments: 1204,
    shares: 2310,
    duration_seconds: 38,
    thumbnail_url: null,
    url: `https://www.instagram.com/reel/${seq}/`,
    analysis_status: 'done',
    outlier_tier: 'viral',
    outlier_score: 6.8,
    account: { handle, avatar_path: null, kind },
    analysis: [{ topic: `Tema ${seq}` }],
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
    return String(body.url).includes('instagram.com') ? json(202, { jobId: 'j-1' }) : json(400, { error: 'invalid_url' })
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
  seq = 0
  db.tables = { post_with_score: [], reddit_post: [], subreddit: [], job: [], account: [] }
  db.filters = []
  nav.push.mockReset()
  nav.replace.mockReset()
  nav.params = new URLSearchParams()
})

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function renderPage(query = '') {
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

describe('Biblioteca', () => {
  it('card de post com curtidas nulas mostra "—" e não 0', async () => {
    db.tables.post_with_score!.push(post('clinicasorriso', 'own', { likes: null, comments: 64, shares: null }))
    await renderPage('aba=meus')

    const card = await screen.findByRole('article', { name: /@clinicasorriso/ })
    const likes = within(card).getByLabelText('Curtidas')
    expect(likes).toHaveTextContent('—')
    expect(likes).not.toHaveTextContent('0')
    expect(within(card).getByLabelText('Comentários')).toHaveTextContent('64')
  })

  it('filtros e aba vão para a URL e voltam dela', async () => {
    db.tables.post_with_score!.push(post('dra.marina', 'rival', { format: 'reel' }))
    const user = await renderPage('aba=rivais&formato=reel&ordem=views')

    // Da URL para a tela: aba, formato e ordenação.
    expect(screen.getByRole('tab', { name: 'Rivais' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: /Formato/ })).toHaveTextContent('Reel')
    expect(screen.getByRole('button', { name: /Ordenar/ })).toHaveTextContent('Mais views')
    await screen.findByRole('article', { name: /@dra\.marina/ })
    expect(db.filters).toContainEqual(['post_with_score', 'account.kind', 'rival'])
    expect(db.filters).toContainEqual(['post_with_score', 'format', ['reel']])

    // Da tela para a URL.
    await user.click(screen.getByRole('button', { name: /Ordenar/ }))
    await user.click(await screen.findByRole('menuitemradio', { name: 'Mais comentários' }))
    expect(nav.replace).toHaveBeenLastCalledWith('/biblioteca?aba=rivais&formato=reel&ordem=comentarios', {
      scroll: false,
    })

    await user.click(screen.getByRole('tab', { name: 'Referências' }))
    expect(nav.replace).toHaveBeenLastCalledWith('/biblioteca?aba=referencias&formato=reel&ordem=views', {
      scroll: false,
    })
  })

  it('seleção múltipla → Apagar pede confirmação e chama deletePosts', async () => {
    db.tables.post_with_score!.push(
      post('clinicasorriso', 'own'),
      post('clinicasorriso', 'own'),
      post('clinicasorriso', 'own'),
    )
    const user = await renderPage('aba=meus&vista=tabela')

    const table = await screen.findByRole('table')
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(3)
    await user.click(within(rows[0]!).getByRole('checkbox'))
    await user.click(within(rows[2]!).getByRole('checkbox'))
    expect(screen.getByText('2 selecionados')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Apagar' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Apagar 2 posts?' })
    expect(callsTo('POST', '/v1/posts/delete')).toHaveLength(0)
    await user.click(within(dialog).getByRole('button', { name: 'Apagar 2 posts' }))

    await waitFor(() => expect(callsTo('POST', '/v1/posts/delete')).toHaveLength(1))
    expect(bodyOf(callsTo('POST', '/v1/posts/delete')[0]!)).toEqual({ postIds: ['p-1', 'p-3'] })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  })

  it('analisar link inválido mostra a mensagem de link inválido', async () => {
    const user = await renderPage('aba=referencias')

    await user.type(screen.getByLabelText('Analisar link'), 'https://example.com/foo')
    await user.click(screen.getByRole('button', { name: 'Analisar' }))

    expect(await screen.findByText('Esse link não parece um post do Instagram ou do LinkedIn')).toBeInTheDocument()
    expect(callsTo('POST', '/v1/posts/analyze')).toHaveLength(1)
  })

  it('aba Rivais vazia mostra "Adicione um rival em Conexões"', async () => {
    db.tables.post_with_score!.push(post('clinicasorriso', 'own'))
    await renderPage('aba=rivais')

    expect(await screen.findByText('Adicione um rival em Conexões')).toBeInTheDocument()
  })

  it('criar card a partir de post do Reddit navega para a pipeline com o card', async () => {
    db.tables.subreddit!.push({ id: 's-1', name: 'odontologia', is_active: true, origin: 'web', origin_detail: null, created_at: '2026-10-01T00:00:00Z', posts: [{ count: 1 }] })
    db.tables.reddit_post!.push({
      id: 'r-1',
      subreddit_id: 's-1',
      title: 'Por que implante dentário é tão caro no Brasil?',
      body: 'Recebi um orçamento de R$ 4.500 por dente.',
      score: 2400,
      num_comments: 1032,
      posted_at: '2026-10-14T20:00:00Z',
      url: 'https://www.reddit.com/r/odontologia/comments/abc/',
      subreddit: { name: 'odontologia' },
    })
    const user = await renderPage('aba=reddit')

    const item = await screen.findByRole('article', { name: /Por que implante dentário/ })
    await user.click(within(item).getByRole('button', { name: 'Criar card' }))

    await waitFor(() => expect(callsTo('POST', '/v1/pipeline')).toHaveLength(1))
    expect(bodyOf(callsTo('POST', '/v1/pipeline')[0]!)).toEqual({
      sourceRedditPostId: 'r-1',
      title: 'Por que implante dentário é tão caro no Brasil?',
      platform: 'instagram',
      format: 'reel',
    })
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/pipeline?card=card-1'))
  })
})
