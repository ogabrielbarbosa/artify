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
  if (route === 'POST /v1/audience-questions/collect') return json(202, { jobId: 'j-col' })
  if (route.startsWith('PATCH /v1/audience-questions/')) return json(200, { question: { id: route.split('/').pop(), status: body.status } })
  if (route === 'POST /v1/pipeline') {
    return json(201, { card: { id: 'card-1', title: body.title, format: body.format, status: 'idea' } })
  }
  return json(404, { error: 'not_found' })
}

const callsTo = (method: string, path: string) =>
  fetchMock.mock.calls.filter(([u, i]) => new URL(String(u)).pathname === path && (i?.method ?? 'GET') === method)
const bodyOf = (call: Parameters<typeof fetch>) => JSON.parse(String(call[1]!.body)) as Row

function q(id: string, over: Row = {}): Row {
  return {
    id,
    company_id: 'c-1',
    text: `Pergunta ${id}`,
    kind: 'question',
    mentions: 12,
    likes: 48,
    last_seen: '2026-10-22T15:00:00Z',
    status: 'open',
    used_card_id: null,
    examples: [
      { comment_id: `${id}-a`, post_id: 'p-1', excerpt: 'como liga no zap?', like_count: 9 },
      { comment_id: `${id}-b`, post_id: null, excerpt: 'ensina whatsapp', like_count: 3 },
    ],
    ...over,
  }
}
const connect = (scope = true) =>
  db.tables.platform_connection_public!.push({ company_id: 'c-1', platform: 'instagram', status: 'active', can_manage_comments: scope })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true })
  vi.setSystemTime(new Date('2026-10-23T13:00:00Z'))
  vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://api.test')
  fetchMock.mockImplementation(api)
  vi.stubGlobal('fetch', fetchMock)
  setActingCompany(null)
  db.tables = {
    research_run: [],
    research_item: [],
    research_idea: [],
    job: [],
    account: [],
    post: [],
    post_with_score: [],
    audience_question: [],
    platform_connection_public: [],
  }
  nav.push.mockReset()
  nav.params = new URLSearchParams('aba=pesquisa')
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
const panel = () => screen.findByRole('region', { name: 'Perguntas do seu público' })

describe('Perguntas do seu público', () => {
  it('sem conexão pede para conectar o Instagram', async () => {
    await renderPage()
    const p = await panel()
    expect(await within(p).findByText('Conecte o Instagram para ler os comentários.')).toBeTruthy()
    expect(within(p).getByRole('link', { name: 'Conectar o Instagram' }).getAttribute('href')).toBe('/conexoes')
  })

  it('conectado sem o escopo pede para reconectar', async () => {
    connect(false)
    await renderPage()
    expect(await within(await panel()).findByText('Desconecte e conecte o Instagram de novo, autorizando os comentários.')).toBeTruthy()
  })

  it('no LinkedIn: disponível só para Instagram', async () => {
    connect()
    await renderPage('aba=pesquisa&rede=linkedin')
    expect(await within(await panel()).findByText('Disponível só para Instagram.')).toBeTruthy()
  })

  it('conectado sem perguntas: primeira leitura às 3h; ler agora; desabilitado com job ativo', async () => {
    connect()
    const user = await renderPage()
    const p = await panel()
    expect(await within(p).findByText('A primeira leitura sai às 3h — ou leia agora.')).toBeTruthy()
    await user.click(within(p).getByRole('button', { name: 'Ler comentários agora' }))
    await waitFor(() => expect(callsTo('POST', '/v1/audience-questions/collect')).toHaveLength(1))
    expect(await within(p).findByRole('button', { name: 'Lendo comentários…' })).toHaveProperty('disabled', true)
  })

  it('linha com tipo, menções, curtidas e trechos; descartar', async () => {
    connect()
    db.tables.audience_question!.push(q('q1'), q('q2', { kind: 'praise', text: 'Muito bom' }))
    const user = await renderPage()
    const p = await panel()
    expect(await within(p).findByText('Pergunta q1')).toBeTruthy()
    expect(within(p).queryByText('Muito bom')).toBeNull()
    expect(within(p).getByText('Pergunta')).toBeTruthy()
    expect(within(p).getByText('12 menções · 48 curtidas · última em 22/10')).toBeTruthy()
    await user.click(within(p).getByRole('button', { name: 'Trechos' }))
    expect(within(p).getByText(/como liga no zap\?/)).toBeTruthy()
    expect(within(p).getByRole('link', { name: 'ver post' }).getAttribute('href')).toBe('/biblioteca/post/p-1')
    await user.click(within(p).getByRole('button', { name: 'Descartar' }))
    await waitFor(() => expect(callsTo('PATCH', '/v1/audience-questions/q1')).toHaveLength(1))
    expect(bodyOf(callsTo('PATCH', '/v1/audience-questions/q1')[0]!)).toEqual({ status: 'dismissed' })
  })

  it('criar card usa a pergunta e marca usada com o card', async () => {
    connect()
    db.tables.audience_question!.push(q('q1'))
    const user = await renderPage()
    const p = await panel()
    await user.click(await within(p).findByRole('button', { name: 'Criar card' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Criar card' }))
    await waitFor(() => expect(callsTo('POST', '/v1/pipeline')).toHaveLength(1))
    const created = bodyOf(callsTo('POST', '/v1/pipeline')[0]!)
    expect(created.title).toBe('Pergunta q1')
    expect(String(created.research)).toContain('> como liga no zap?')
    expect(created).not.toHaveProperty('sourceResearchIdeaId')
    await waitFor(() => expect(callsTo('PATCH', '/v1/audience-questions/q1')).toHaveLength(1))
    expect(bodyOf(callsTo('PATCH', '/v1/audience-questions/q1')[0]!)).toEqual({ status: 'used', cardId: 'card-1' })
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/pipeline?card=card-1'))
  })
})
