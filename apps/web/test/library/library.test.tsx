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
    const user = await renderPage('aba=inspiracao&formato=reel&ordem=views')

    // Da URL para a tela: aba, formato e ordenação.
    expect(screen.getByRole('tab', { name: 'Perfis de inspiração' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: /Filtros/ })).toHaveTextContent('1')
    expect(screen.getByRole('button', { name: /Filtros/ })).toHaveAccessibleName(/Mais views/)
    const applied = screen.getByRole('list', { name: 'Filtros aplicados' })
    expect(within(applied).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Mais views', 'Reel', 'Limpar'])
    await screen.findByRole('article', { name: /@dra\.marina/ })
    expect(db.filters).toContainEqual(['post_with_score', 'account.kind', ['rival', 'reference']])
    expect(db.filters).toContainEqual(['post_with_score', 'format', ['reel']])

    // Da tela para a URL.
    // Ordenação fica no popover de filtros.
    await user.click(screen.getByRole('button', { name: /Filtros/ }))
    const sort = await screen.findByRole('radiogroup', { name: 'Ordenar por' })
    expect(within(sort).getByRole('radio', { name: 'Mais views' })).toBeChecked()
    await user.click(within(sort).getByRole('radio', { name: 'Mais comentários' }))
    await user.click(screen.getByRole('button', { name: 'Aplicar' }))
    expect(nav.replace).toHaveBeenLastCalledWith('/biblioteca?aba=inspiracao&formato=reel&ordem=comentarios', {
      scroll: false,
    })

    await user.click(screen.getByRole('tab', { name: 'Meus posts' }))
    expect(nav.replace).toHaveBeenLastCalledWith('/biblioteca?aba=meus&formato=reel&ordem=views', {
      scroll: false,
    })
  })

  it('popover de filtros: rascunho só vai para a URL no Aplicar; Cancelar descarta', async () => {
    db.tables.post_with_score!.push(post('clinicasorriso', 'own'))
    const user = await renderPage('aba=meus')
    await screen.findByRole('article', { name: /@clinicasorriso/ })
    expect(screen.queryByRole('list', { name: 'Filtros aplicados' })).not.toBeInTheDocument()

    // Escolher e cancelar não muda nada.
    await user.click(screen.getByRole('button', { name: /Filtros/ }))
    let panel = await screen.findByRole('dialog', { name: 'Filtros' })
    await user.click(within(panel).getByRole('button', { name: 'Reel' }))
    await user.click(within(panel).getByRole('button', { name: 'Cancelar' }))
    expect(nav.replace).not.toHaveBeenCalled()

    // Reabre do zero; escolhe formato, outlier, análise e período e aplica de uma vez.
    await user.click(screen.getByRole('button', { name: /Filtros/ }))
    panel = await screen.findByRole('dialog', { name: 'Filtros' })
    expect(within(panel).getByRole('button', { name: 'Reel' })).toHaveAttribute('aria-pressed', 'false')
    await user.click(within(panel).getByRole('button', { name: 'Reel' }))
    await user.click(within(panel).getByRole('button', { name: 'Viral' }))
    await user.click(within(panel).getByRole('button', { name: 'Analisado' }))
    await user.click(within(panel).getByRole('radio', { name: '30 dias' }))
    expect(nav.replace).not.toHaveBeenCalled()
    await user.click(within(panel).getByRole('button', { name: 'Aplicar' }))
    expect(nav.replace).toHaveBeenCalledTimes(1)
    const href = String(nav.replace.mock.calls[0]![0])
    expect(href).toContain('formato=reel')
    expect(href).toContain('periodo=30d')
    expect(href).toContain('outlier=viral')
    expect(href).toContain('analise=done')
    expect(screen.queryByRole('dialog', { name: 'Filtros' })).not.toBeInTheDocument()
  })

  it('etiqueta aplicada: × tira só aquele filtro; Limpar tira todos', async () => {
    db.tables.post_with_score!.push(post('clinicasorriso', 'own', { format: 'reel' }))
    const user = await renderPage('aba=meus&formato=reel,carousel&periodo=7d')
    const applied = screen.getByRole('list', { name: 'Filtros aplicados' })
    expect(within(applied).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['7 dias', 'Reel', 'Carrossel', 'Limpar'])
    expect(screen.getByRole('button', { name: /Filtros/ })).toHaveTextContent('3')

    await user.click(within(applied).getByRole('button', { name: 'Remover filtro Reel' }))
    expect(nav.replace).toHaveBeenLastCalledWith('/biblioteca?aba=meus&formato=carousel&periodo=7d', { scroll: false })

    await user.click(within(applied).getByRole('button', { name: 'Limpar' }))
    expect(nav.replace).toHaveBeenLastCalledWith('/biblioteca?aba=meus', { scroll: false })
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

  it('grade: card sem caixa; ⋯ → Selecionar abre o modo seleção, clique no card alterna, Esc sai', async () => {
    db.tables.post_with_score!.push(
      post('clinicasorriso', 'own'),
      post('clinicasorriso', 'own'),
      post('clinicasorriso', 'own'),
    )
    const user = await renderPage('aba=meus')

    await screen.findAllByRole('article')
    const cards = () => screen.getAllByRole('article')
    expect(cards()).toHaveLength(3)
    expect(within(cards()[0]!).queryByRole('checkbox')).not.toBeInTheDocument()

    await user.click(within(cards()[0]!).getByRole('button', { name: 'Mais ações' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Selecionar' }))
    expect(screen.getByText('1 selecionado')).toBeInTheDocument()
    expect(within(cards()[0]!).getByRole('button', { name: /Selecionar post/ })).toHaveAttribute('aria-pressed', 'true')
    expect(within(cards()[1]!).queryByRole('button', { name: 'Mais ações' })).not.toBeInTheDocument()

    await user.click(within(cards()[2]!).getByRole('button', { name: /Selecionar post/ }))
    expect(screen.getByText('2 selecionados')).toBeInTheDocument()
    await user.click(within(cards()[0]!).getByRole('button', { name: /Selecionar post/ }))
    expect(screen.getByText('1 selecionado')).toBeInTheDocument()
    expect(nav.push).not.toHaveBeenCalled()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('region', { name: 'Seleção' })).not.toBeInTheDocument()
    expect(within(cards()[0]!).queryByRole('button', { name: /Selecionar post/ })).not.toBeInTheDocument()
  })

  it('grade: ⋯ → Apagar pede confirmação e apaga só aquele post', async () => {
    db.tables.post_with_score!.push(post('clinicasorriso', 'own'), post('clinicasorriso', 'own'))
    const user = await renderPage('aba=meus')

    const [, second] = await screen.findAllByRole('article')
    await user.click(within(second!).getByRole('button', { name: 'Mais ações' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Apagar' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Apagar 1 post?' })
    expect(callsTo('POST', '/v1/posts/delete')).toHaveLength(0)
    await user.click(within(dialog).getByRole('button', { name: 'Apagar post' }))

    await waitFor(() => expect(callsTo('POST', '/v1/posts/delete')).toHaveLength(1))
    expect(bodyOf(callsTo('POST', '/v1/posts/delete')[0]!)).toEqual({ postIds: ['p-2'] })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  })

  it('analisar link inválido mostra a mensagem de link inválido', async () => {
    const user = await renderPage('aba=inspiracao')

    await user.click(screen.getByRole('button', { name: 'Colar link para analisar' }))
    await user.type(screen.getByLabelText('Analisar link'), 'https://example.com/foo')
    await user.click(screen.getByRole('button', { name: 'Analisar' }))

    expect(await screen.findByText('Esse link não parece um post do Instagram ou do LinkedIn')).toBeInTheDocument()
    expect(callsTo('POST', '/v1/posts/analyze')).toHaveLength(1)
  })

  it('aba Perfis de inspiração vazia mostra "Adicione um perfil de inspiração em Conexões"', async () => {
    db.tables.post_with_score!.push(post('clinicasorriso', 'own'))
    await renderPage('aba=inspiracao')

    expect(await screen.findByText('Adicione um perfil de inspiração em Conexões')).toBeInTheDocument()
  })

  it('abas: Meus posts, Perfis de inspiração e Reddit', async () => {
    await renderPage('aba=meus')
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Meus posts', 'Perfis de inspiração', 'Reddit'])
  })

  it('aba de inspiração mostra posts de rival e de reference, não os próprios', async () => {
    db.tables.post_with_score!.push(
      post('dra.marina', 'rival'),
      post('avulso.perfil', 'reference'),
      post('clinicasorriso', 'own'),
    )
    await renderPage('aba=referencias')

    expect(screen.getByRole('tab', { name: 'Perfis de inspiração' })).toHaveAttribute('aria-selected', 'true')
    await screen.findByRole('article', { name: /@dra\.marina/ })
    expect(screen.getByRole('article', { name: /@avulso\.perfil/ })).toBeInTheDocument()
    expect(screen.queryByRole('article', { name: /@clinicasorriso/ })).not.toBeInTheDocument()
  })

  it('busca semântica na aba de inspiração busca rival e reference à parte e junta por similaridade', async () => {
    db.tables.post_with_score!.push(
      post('dra.marina', 'rival'),
      post('clinicasorriso', 'own'),
      post('avulso.perfil', 'reference'),
    )
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input))
      if (url.pathname === '/v1/posts/search') {
        const kind = url.searchParams.get('kind')
        if (kind === 'rival') return json(200, { hits: [{ postId: 'p-1', similarity: 0.7 }] })
        if (kind === 'reference') return json(200, { hits: [{ postId: 'p-3', similarity: 0.9 }] })
        // Sem kind, o banco devolveria os próprios primeiro e empurraria os outros para fora dos 50.
        return json(200, { hits: [{ postId: 'p-2', similarity: 0.99 }] })
      }
      return api(input, init)
    })
    await renderPage('aba=inspiracao&q=implante')

    await screen.findByRole('article', { name: /@avulso\.perfil/ })
    const names = screen.getAllByRole('article').map((a) => a.getAttribute('aria-label') ?? a.textContent ?? '')
    expect(names.findIndex((n) => n.includes('@avulso.perfil'))).toBeLessThan(names.findIndex((n) => n.includes('@dra.marina')))
    expect(screen.queryByRole('article', { name: /@clinicasorriso/ })).not.toBeInTheDocument()
    const kinds = callsTo('GET', '/v1/posts/search').map(([u]) => new URL(String(u)).searchParams.get('kind'))
    expect(new Set(kinds)).toEqual(new Set(['rival', 'reference']))
  })

  it('filtro de conta na aba de inspiração lista rivais e referências', async () => {
    const acc = (id: string, handle: string, kind: string) => ({
      id, handle, kind, platform: 'instagram', company_id: 'c-1', creator_id: null, status: 'active',
      display_name: null, avatar_path: null, snapshots: [], jobs: [], posts: [{ count: 1 }],
    })
    db.tables.account!.push(acc('a-r', 'dra.marina', 'rival'), acc('a-f', 'avulso.perfil', 'reference'), acc('a-o', 'clinicasorriso', 'own'))
    const user = await renderPage('aba=inspiracao')

    await user.click(await screen.findByRole('button', { name: /^Conta:/ }))
    const items = (await screen.findAllByRole('menuitemradio')).map((i) => i.textContent)
    expect(items).toEqual(expect.arrayContaining(['Todas', '@dra.marina', '@avulso.perfil']))
    expect(items.join(' ')).not.toContain('clinicasorriso')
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
