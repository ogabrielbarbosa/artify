import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), search: '' }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/conexoes',
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
}))

type Row = Record<string, unknown>
/** "Banco" lido pelo Supabase falso; a api falsa (fetch) escreve nele. */
const db = vi.hoisted(() => ({
  account: [] as Row[],
  subreddit: [] as Row[],
  job: [] as Row[],
  filters: [] as [string, string, unknown][],
  /** `kind` de conta cuja leitura falha (simula erro do PostgREST). */
  failKind: null as string | null,
}))

/** `creator` lido pelo Supabase falso: uma pessoa por `creator_id` das contas own/rival (o nome vem da primeira). */
function creatorsFromAccounts(): Row[] {
  const seen = new Map<string, Row>()
  for (const a of db.account) {
    if (a.kind === 'reference' || !a.creator_id || seen.has(String(a.creator_id))) continue
    seen.set(String(a.creator_id), {
      id: a.creator_id,
      kind: a.kind,
      display_name: a.creator_name ?? a.display_name ?? a.handle,
      notes: null,
      created_at: a.created_at,
    })
  }
  return [...seen.values()]
}

vi.mock('../../src/lib/supabase-browser', () => {
  function builder(table: string) {
    const eqs: [string, unknown][] = []
    const ins: [string, unknown[]][] = []
    const b = {
      select: () => b,
      eq: (col: string, value: unknown) => {
        eqs.push([col, value])
        db.filters.push([table, col, value])
        return b
      },
      in: (col: string, values: unknown[]) => {
        ins.push([col, values])
        return b
      },
      order: () => b,
      limit: () => b,
      then: (resolve: (r: { data: Row[] | null; error: Error | null }) => unknown) => {
        if (table === 'account' && db.failKind && eqs.some(([c, v]) => c === 'kind' && v === db.failKind)) {
          return Promise.resolve({ data: null, error: new Error('falhou') }).then(resolve)
        }
        const source: Row[] = table === 'creator' ? creatorsFromAccounts() : (db[table as 'account' | 'subreddit' | 'job'] ?? [])
        const rows = source.filter(
          (r) =>
            eqs.every(([col, v]) => col === 'company_id' || r[col] === v) &&
            ins.every(([col, vs]) => vs.includes(r[col])),
        )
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
        signOut: async () => ({ error: null }),
      },
      from: (table: string) => builder(table),
      channel: () => channel,
      removeChannel: async () => {},
    }),
  }
})

import ConexoesPage from '../../src/app/(app)/conexoes/page'
import { AppProviders } from '../../src/components/shell/AppShell'
import { setActingCompany } from '../../src/lib/api'

const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

let seq = 0
let failOwnAdd = false
let failOwnExists = false

function account(handle: string, kind: string, over: Row = {}): Row {
  seq += 1
  return {
    id: `a-${seq}`,
    platform: 'instagram',
    creator_id: kind === 'reference' ? null : `p-${seq}`,
    platform_data: {},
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
    created_at: new Date(2026, 9, 1, 10, seq).toISOString(),
    last_synced_at: '2026-10-15T10:00:00Z',
    snapshots: [{ followers: 12_400, following: 310, post_count: 48, captured_at: '2026-10-15T10:00:00Z' }],
    jobs: [],
    posts: [{ count: 0 }],
    ...over,
  }
}

function subreddit(name: string, over: Row = {}): Row {
  seq += 1
  return {
    id: `s-${seq}`,
    name,
    is_active: true,
    origin: 'web',
    origin_detail: null,
    created_at: new Date(2026, 9, 1, 11, seq).toISOString(),
    posts: [{ count: 1284 }],
    ...over,
  }
}

function job(over: Row = {}): Row {
  seq += 1
  return {
    id: `j-${seq}`,
    kind: 'sync_account',
    status: 'succeeded',
    progress: 50,
    total: 50,
    error: null,
    origin: 'web',
    origin_detail: null,
    account_id: null,
    created_at: '2026-10-15T07:00:00Z',
    started_at: '2026-10-15T07:00:00Z',
    finished_at: '2026-10-15T07:03:00Z',
    account: null,
    ...over,
  }
}

/** api falsa, com as regras do core que os testes exercitam. */
async function api(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input))
  const method = init?.method ?? 'GET'
  const body = init?.body ? (JSON.parse(String(init.body)) as Row) : {}
  const route = `${method} ${url.pathname}`
  const own = db.account.find((a) => a.kind === 'own')

  if (route === 'GET /v1/me') {
    return json(200, {
      user: { id: 'u-1', email: 'ana@clinica.com', name: 'Ana', isPlatformAdmin: false },
      company: { id: 'c-1', name: 'Clínica Sorriso', niche: null },
      actingAsAdmin: false,
      companies: [],
      ownAccount: own ? { id: own.id, handle: own.handle, status: own.status } : null,
    })
  }
  if (route === 'POST /v1/accounts') {
    const raw = String(body.input).trim()
    const linkedin = /linkedin\.com\/in\/([^/?#]+)/i.exec(raw)
    const platform = linkedin ? 'linkedin' : 'instagram'
    const handle = (linkedin ? linkedin[1]! : raw.replace(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\//i, '').replace(/^@/, '')).toLowerCase()
    if (/falha/.test(raw)) return json(400, { error: 'invalid_handle' })
    if (body.kind === 'own' && failOwnAdd) return json(400, { error: 'invalid_handle' })
    if (body.kind === 'own' && failOwnExists) return json(409, { error: 'own_exists', detail: 'já existe uma conta própria no LinkedIn; remova-a antes' })
    const existing = db.account.find((a) => a.handle === handle && a.platform === platform)
    if (existing && existing.kind !== 'reference') return json(409, { error: 'account_exists' })
    if (existing) existing.kind = body.kind
    const creatorId = typeof body.creatorId === 'string' ? body.creatorId : undefined
    const sibling = creatorId ? db.account.find((a) => a.creator_id === creatorId) : undefined
    const row =
      existing ??
      account(handle, String(body.kind), {
        platform,
        ...(creatorId ? { creator_id: creatorId, creator_name: sibling?.creator_name ?? sibling?.display_name } : {}),
        ...(typeof body.displayName === 'string' ? { creator_name: body.displayName } : {}),
      })
    if (!existing) db.account.push(row)
    return json(201, {
      account: { id: row.id, handle, kind: body.kind, status: 'active', companyId: 'c-1' },
      creator: { id: row.creator_id },
      jobId: 'j',
    })
  }
  if (method === 'PATCH' && url.pathname.startsWith('/v1/creators/')) {
    const id = url.pathname.split('/').pop()
    for (const a of db.account) if (a.creator_id === id) a.creator_name = body.displayName
    return json(200, { id, displayName: body.displayName })
  }
  if (method === 'DELETE' && url.pathname.startsWith('/v1/creators/')) {
    const id = url.pathname.split('/').pop()
    const n = db.account.filter((a) => a.creator_id === id).length
    db.account = db.account.filter((a) => a.creator_id !== id)
    return json(200, { deletedAccounts: n })
  }
  if (method === 'DELETE' && url.pathname.startsWith('/v1/accounts/')) {
    const id = url.pathname.split('/').pop()
    db.account = db.account.filter((a) => a.id !== id)
    return new Response(null, { status: 204 })
  }
  if (method === 'POST' && /^\/v1\/accounts\/[^/]+\/sync$/.test(url.pathname)) return json(202, { jobId: 'j-sync' })
  if (method === 'POST' && /^\/v1\/accounts\/[^/]+\/ingest$/.test(url.pathname)) return json(202, { jobId: 'j-ingest' })
  if (method === 'POST' && /^\/v1\/accounts\/[^/]+\/sync-profile$/.test(url.pathname)) {
    return json(202, { jobId: 'j-profile' })
  }
  if (method === 'PATCH' && url.pathname.startsWith('/v1/subreddits/')) {
    const id = url.pathname.split('/').pop()
    const sub = db.subreddit.find((s) => s.id === id)!
    sub.is_active = body.isActive
    return json(200, { subreddit: { id, name: sub.name, isActive: body.isActive, companyId: 'c-1' } })
  }
  if (route === 'POST /v1/reddit/sync') return json(202, { jobId: 'j-reddit' })
  return json(404, { error: 'not_found' })
}

function callsTo(method: string, path: string) {
  return fetchMock.mock.calls.filter(([u, i]) => new URL(String(u)).pathname === path && (i?.method ?? 'GET') === method)
}
const bodyOf = (call: Parameters<typeof fetch>) => JSON.parse(String(call[1]!.body)) as Row

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://api.test')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://supabase.test')
  fetchMock.mockImplementation(api)
  vi.stubGlobal('fetch', fetchMock)
  setActingCompany(null)
  seq = 0
  failOwnAdd = false
  failOwnExists = false
  db.account = []
  db.failKind = null
  db.subreddit = []
  db.job = []
  db.filters = []
  nav.push.mockReset()
  nav.replace.mockReset()
  nav.search = ''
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
      <ConexoesPage />
    </AppProviders>,
  )
  await screen.findByRole('heading', { name: 'Conexões' })
  return user
}

describe('Conexões', () => {
  it('Minha conta é uma linha (sem card) e "Sincronizar perfil" chama a rota sync-profile', async () => {
    db.account.push(
      account('ogabarbosa', 'own', {
        display_name: 'Gabriel Barbosa',
        bio: 'SJC - SP',
        avatar_path: 'c-1/a-1/x.jpg',
        snapshots: [{ followers: 7965, following: 302, post_count: 9, captured_at: '2026-10-15T10:00:00Z' }],
      }),
    )
    const user = await renderPage()

    const section = await screen.findByRole('region', { name: 'Minha conta' })
    const row = await within(section).findByRole('listitem')
    expect(within(row).getByText('@ogabarbosa')).toBeInTheDocument()
    expect(within(section).queryByRole('article')).not.toBeInTheDocument()
    await user.click(within(section).getByRole('button', { name: 'Sincronizar perfil' }))

    await waitFor(() => expect(callsTo('POST', '/v1/accounts/a-1/sync-profile')).toHaveLength(1))
    expect(callsTo('POST', '/v1/accounts/a-1/sync')).toHaveLength(0)
    expect(within(section).getByRole('button', { name: 'Trocar @' })).toBeInTheDocument()
  })

  it('"Coletar histórico completo" da Minha conta chama a rota ingest', async () => {
    db.account.push(account('ogabarbosa', 'own'))
    const user = await renderPage()

    const section = await screen.findByRole('region', { name: 'Minha conta' })
    await user.click(await within(section).findByRole('button', { name: 'Ações de @ogabarbosa' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Coletar histórico completo' }))

    await waitFor(() => expect(callsTo('POST', '/v1/accounts/a-1/ingest')).toHaveLength(1))
    expect(callsTo('POST', '/v1/accounts/a-1/sync')).toHaveLength(0)
  })

  it('"Coletar histórico completo" do rival chama a rota ingest', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.account.push(account('dra.julianasmile', 'rival'))
    const user = await renderPage()

    await user.click(await screen.findByRole('button', { name: 'Ações de @dra.julianasmile' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Coletar histórico completo' }))

    await waitFor(() => expect(callsTo('POST', '/v1/accounts/a-2/ingest')).toHaveLength(1))
  })

  it('clicar no @ do rival abre o drawer com o perfil completo e o link da Biblioteca', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.account.push(
      account('dra.julianasmile', 'rival', {
        display_name: 'Dra. Juliana',
        bio: 'Ortodontista em SP',
        is_verified: true,
      }),
    )
    const user = await renderPage()

    const name = await screen.findByRole('button', { name: '@dra.julianasmile' })
    expect(screen.queryByText('Ortodontista em SP')).not.toBeInTheDocument()
    await user.click(name)

    const drawer = await screen.findByRole('dialog', { name: '@dra.julianasmile' })
    expect(within(drawer).getByText('Ortodontista em SP')).toBeInTheDocument()
    expect(within(drawer).getByRole('img', { name: 'Conta verificada' })).toBeInTheDocument()
    expect(within(drawer).getByRole('list', { name: 'Números do perfil' })).toBeInTheDocument()
    expect(within(drawer).getByRole('link', { name: /Abrir no Instagram/ })).toHaveAttribute(
      'href',
      'https://www.instagram.com/dra.julianasmile/',
    )
    const rival = db.account.find((a) => a.handle === 'dra.julianasmile')!
    expect(within(drawer).getByRole('link', { name: /Ver posts na Biblioteca/ })).toHaveAttribute(
      'href',
      `/biblioteca?aba=inspiracao&conta=${rival.id}`,
    )
  })

  it('passar o mouse no @ não abre mais cartão nenhum', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.account.push(account('dra.julianasmile', 'rival', { bio: 'Ortodontista em SP' }))
    const user = await renderPage()

    await user.hover(await screen.findByRole('button', { name: '@dra.julianasmile' }))
    await new Promise((r) => setTimeout(r, 500))
    expect(screen.queryByText('Ortodontista em SP')).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('os perfis só analisados também abrem o drawer pelo nome', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.account.push(account('marketingodonto', 'reference', { bio: 'Marketing para dentistas' }))
    const user = await renderPage()

    await user.click(await screen.findByRole('button', { name: '@marketingodonto' }))
    const drawer = await screen.findByRole('dialog', { name: '@marketingodonto' })
    expect(within(drawer).getByText('Marketing para dentistas')).toBeInTheDocument()
    const ref = db.account.find((a) => a.handle === 'marketingodonto')!
    expect(within(drawer).getByRole('link', { name: /Ver posts na Biblioteca/ })).toHaveAttribute(
      'href',
      `/biblioteca?aba=inspiracao&conta=${ref.id}`,
    )
  })

  it('Esc fecha o drawer e o foco volta ao nome', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.account.push(account('dra.julianasmile', 'rival', { bio: 'Ortodontista em SP' }))
    const user = await renderPage()

    const name = await screen.findByRole('button', { name: '@dra.julianasmile' })
    await user.click(name)
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(name).toHaveFocus()
  })

  it('Minha conta mostra "N posts coletados" e a barra de progresso do job', async () => {
    db.account.push(
      account('ogabarbosa', 'own', {
        display_name: 'Gabriel Barbosa',
        posts: [{ count: 9 }],
        jobs: [
          {
            id: 'j-y',
            kind: 'sync_account',
            status: 'running',
            progress: 3,
            total: 9,
            error: null,
            created_at: '2026-10-15T07:00:00Z',
            started_at: '2026-10-15T07:00:00Z',
            finished_at: null,
          },
        ],
      }),
    )
    await renderPage()

    const section = await screen.findByRole('region', { name: 'Minha conta' })
    expect(await within(section).findByText('Gabriel Barbosa · 9 posts coletados')).toBeInTheDocument()
    expect(within(section).getByRole('progressbar', { name: /@ogabarbosa$/ })).toBeInTheDocument()
  })

  it('as linhas de rivais mostram a foto pelo avatar_path', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.account.push(account('dra.julianasmile', 'rival', { display_name: 'Dra. Juliana', avatar_path: 'c-1/a-2/y.jpg' }))
    await renderPage()

    expect(await screen.findByRole('img', { name: 'Dra. Juliana' })).toHaveAttribute(
      'src',
      'http://supabase.test/storage/v1/object/public/avatars/c-1/a-2/y.jpg',
    )
  })

  it('remover rival pede confirmação com a contagem de posts', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.account.push(account('dra.julianasmile', 'rival', { posts: [{ count: 50 }] }))
    const user = await renderPage()

    await user.click(await screen.findByRole('button', { name: 'Ações de @dra.julianasmile' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Remover conta' }))

    const dialog = await screen.findByRole('alertdialog', { name: 'Remover @dra.julianasmile?' })
    expect(within(dialog).getByText(/Os 50 posts coletados de @dra\.julianasmile serão apagados/)).toBeInTheDocument()
    const confirm = within(dialog).getByRole('button', { name: 'Remover conta' })
    // Só confirma depois de digitar o @ real.
    expect(confirm).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Digite @dra.julianasmile para confirmar'), 'dra.juliana')
    expect(confirm).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Digite @dra.julianasmile para confirmar'), 'smile')
    expect(confirm).toBeEnabled()
    await user.click(confirm)

    await waitFor(() => expect(callsTo('DELETE', '/v1/accounts/a-2')).toHaveLength(1))
    await waitFor(() => expect(screen.queryByText('@dra.julianasmile')).not.toBeInTheDocument())
  })

  it('conta own not_found mostra o alerta e o botão Trocar @', async () => {
    db.account.push(
      account('clinicasorriso', 'own', {
        status: 'not_found',
        last_synced_at: null,
        snapshots: [],
        jobs: [
          {
            id: 'j-x',
            kind: 'ingest_account',
            status: 'failed',
            progress: 0,
            total: null,
            error: 'not_found',
            created_at: '2026-10-15T07:00:00Z',
            started_at: '2026-10-15T07:00:00Z',
            finished_at: '2026-10-15T07:00:12Z',
          },
        ],
      }),
    )
    await renderPage()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Não encontramos @clinicasorriso ou a conta é privada')
    expect(within(alert).getByRole('button', { name: 'Trocar @' })).toBeInTheDocument()
  })

  it('Trocar @ remove a própria e adiciona a nova; se a nova falhar, fica no formulário de Conexões', async () => {
    db.account.push(account('clinicasorriso', 'own', { posts: [{ count: 50 }] }))
    const user = await renderPage()
    const meCalls = () => callsTo('GET', '/v1/me').length
    await screen.findByText('@clinicasorriso')
    const meBefore = meCalls()

    await user.click(screen.getByRole('button', { name: 'Trocar @' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Trocar @clinicasorriso?' })
    expect(dialog).toHaveTextContent('Os posts de @clinicasorriso serão apagados')
    failOwnAdd = true
    await user.type(within(dialog).getByLabelText('Novo @'), '@clinica.nova')
    await user.click(within(dialog).getByRole('button', { name: 'Trocar @' }))

    await waitFor(() => expect(callsTo('DELETE', '/v1/accounts/a-1')).toHaveLength(1))
    expect(bodyOf(callsTo('POST', '/v1/accounts')[0]!)).toEqual({ input: '@clinica.nova', kind: 'own', creatorId: 'p-1' })
    // Sem conta: o formulário do onboarding, com o erro, sem ir para o onboarding.
    expect(await screen.findByLabelText('@ do seu Instagram')).toBeInTheDocument()
    expect(screen.getByText(/Não deu para adicionar @clinica\.nova/)).toBeInTheDocument()
    expect(nav.replace).not.toHaveBeenCalled()
    expect(meCalls()).toBe(meBefore)
  })

  it('Trocar @ com sucesso remove, adiciona e só então recarrega o /v1/me', async () => {
    db.account.push(account('clinicasorriso', 'own', { posts: [{ count: 50 }] }))
    const user = await renderPage()
    await screen.findByText('@clinicasorriso')
    const meBefore = callsTo('GET', '/v1/me').length

    await user.click(screen.getByRole('button', { name: 'Trocar @' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Trocar @clinicasorriso?' })
    await user.type(within(dialog).getByLabelText('Novo @'), '@clinica.nova')
    await user.click(within(dialog).getByRole('button', { name: 'Trocar @' }))

    expect(await screen.findByText('@clinica.nova')).toBeInTheDocument()
    expect(callsTo('DELETE', '/v1/accounts/a-1')).toHaveLength(1)
    expect(bodyOf(callsTo('POST', '/v1/accounts')[0]!)).toEqual({ input: '@clinica.nova', kind: 'own', creatorId: 'p-1' })
    const order = fetchMock.mock.calls.map(([u, i]) => `${i?.method ?? 'GET'} ${new URL(String(u)).pathname}`)
    const del = order.indexOf('DELETE /v1/accounts/a-1')
    const post = order.indexOf('POST /v1/accounts')
    expect(del).toBeLessThan(post)
    await waitFor(() => expect(callsTo('GET', '/v1/me').length).toBeGreaterThan(meBefore))
    expect(order.lastIndexOf('GET /v1/me')).toBeGreaterThan(post)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('Trocar @ para um @ que já é rival não apaga nada', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.account.push(account('dra.julianasmile', 'rival'))
    const user = await renderPage()
    await screen.findByText('@dra.julianasmile')

    await user.click(screen.getByRole('button', { name: 'Trocar @' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Trocar @clinicasorriso?' })
    await user.type(within(dialog).getByLabelText('Novo @'), 'instagram.com/Dra.JulianaSmile')
    await user.click(within(dialog).getByRole('button', { name: 'Trocar @' }))

    expect(await within(dialog).findByText('Essa conta já está em Perfis de inspiração')).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, i]) => i?.method === 'DELETE')).toHaveLength(0)
    expect(callsTo('POST', '/v1/accounts')).toHaveLength(0)
  })

  it('Trocar @ para o mesmo @ não faz nada', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    const user = await renderPage()
    await screen.findByText('@clinicasorriso')

    await user.click(screen.getByRole('button', { name: 'Trocar @' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Trocar @clinicasorriso?' })
    await user.type(within(dialog).getByLabelText('Novo @'), '@ClinicaSorriso')
    await user.click(within(dialog).getByRole('button', { name: 'Trocar @' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(fetchMock.mock.calls.filter(([, i]) => i?.method === 'DELETE' || i?.method === 'POST')).toHaveLength(0)
  })

  it('sem conta própria mostra o formulário do onboarding', async () => {
    await renderPage()
    expect(await screen.findByLabelText('@ do seu Instagram')).toBeInTheDocument()
  })

  it('Acompanhar um perfil só analisado chama addAccount rival', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.account.push(account('marketingodonto', 'reference', { posts: [{ count: 3 }] }))
    const user = await renderPage()

    expect(await screen.findByText('3 posts analisados')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Acompanhar @marketingodonto' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Acompanhar @marketingodonto?' })
    expect(dialog).toHaveTextContent('Vamos coletar os 50 posts mais recentes de @marketingodonto e acompanhar a conta todo dia.')
    await user.click(within(dialog).getByRole('button', { name: 'Acompanhar' }))

    await waitFor(() => expect(callsTo('POST', '/v1/accounts')).toHaveLength(1))
    expect(bodyOf(callsTo('POST', '/v1/accounts')[0]!)).toEqual({ input: 'marketingodonto', kind: 'rival' })
  })

  it('não há seção Referências: os só analisados ficam dentro de Perfis de inspiração', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.account.push(account('dra.julianasmile', 'rival'))
    db.account.push(account('marketingodonto', 'reference', { posts: [{ count: 1 }] }))
    await renderPage()

    const section = (await screen.findByRole('heading', { name: 'Perfis de inspiração', level: 2 })).closest('section')!
    expect(screen.queryByRole('heading', { name: 'Referências' })).not.toBeInTheDocument()
    expect(within(section).getByRole('heading', { name: 'Só posts analisados' })).toBeInTheDocument()
    expect(await within(section).findByRole('button', { name: '@marketingodonto' })).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: '@dra.julianasmile' })).toBeInTheDocument()
  })

  it('só com perfis analisados (sem acompanhados) não mostra o estado vazio', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.account.push(account('marketingodonto', 'reference', { posts: [{ count: 1 }] }))
    await renderPage()

    expect(await screen.findByRole('button', { name: '@marketingodonto' })).toBeInTheDocument()
    expect(screen.queryByText('Adicione perfis de inspiração para comparar e achar ideias')).not.toBeInTheDocument()
  })

  it('falha ao carregar os só analisados mostra o erro, não o estado vazio', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.failKind = 'reference'
    await renderPage()

    expect(
      await screen.findByText('Não conseguimos carregar seus perfis de inspiração. Recarregue a página.', {}, { timeout: 8000 }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Adicione perfis de inspiração para comparar e achar ideias')).not.toBeInTheDocument()
  }, 10_000)

  it('sem nenhum perfil mostra o estado vazio', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    await renderPage()

    expect(await screen.findByText('Adicione perfis de inspiração para comparar e achar ideias')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Só posts analisados' })).not.toBeInTheDocument()
  })

  it('switch do subreddit chama setSubredditActive', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.subreddit.push(subreddit('Dentistry'))
    const user = await renderPage()

    expect(await screen.findByText('1.284 posts coletados')).toBeInTheDocument()
    await user.click(screen.getByRole('switch', { name: 'Ativo' }))

    await waitFor(() => expect(callsTo('PATCH', '/v1/subreddits/s-2')).toHaveLength(1))
    expect(bodyOf(callsTo('PATCH', '/v1/subreddits/s-2')[0]!)).toEqual({ isActive: false })
    expect(await screen.findByRole('switch', { name: 'Pausado' })).not.toBeChecked()
  })

  it('histórico mostra origem "Automático" para automation', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.job.push(job({ origin: 'automation', account: { handle: 'clinicasorriso' } }))
    db.job.push(
      job({
        kind: 'ingest_account',
        status: 'failed',
        progress: 0,
        error: 'not_found',
        origin: 'mcp',
        origin_detail: 'ChatGPT',
        account: { handle: 'dentistadoamor' },
        finished_at: '2026-10-15T07:00:12Z',
      }),
    )
    await renderPage()

    const table = await screen.findByRole('table')
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(3)
    expect(rows[1]).toHaveTextContent('Atualização')
    expect(rows[1]).toHaveTextContent('@clinicasorriso')
    expect(rows[1]).toHaveTextContent('Concluído')
    expect(rows[1]).toHaveTextContent('50 de 50')
    expect(rows[1]).toHaveTextContent('Automático')
    expect(rows[1]).toHaveTextContent('3 min')
    expect(rows[2]).toHaveTextContent('Coleta inicial')
    expect(rows[2]).toHaveTextContent('ChatGPT')
    expect(rows[2]).toHaveTextContent('12 s')
    expect(rows[2]).toHaveTextContent('Conta privada ou inexistente')
    // Nenhum enum cru na tela.
    expect(table).not.toHaveTextContent('automation')
    expect(db.filters).toContainEqual(['job', 'company_id', 'c-1'])
  })
})

describe('Conexões por pessoa', () => {
  it('um rival só com Instagram mostra "+ LinkedIn" (e não "+ Instagram")', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.account.push(account('dra.julianasmile', 'rival', { display_name: 'Dra. Juliana' }))
    await renderPage()

    const card = await screen.findByRole('article', { name: 'Dra. Juliana' })
    expect(within(card).getByRole('button', { name: '+ LinkedIn' })).toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: '+ Instagram' })).not.toBeInTheDocument()
  })

  it('submeter a URL do LinkedIn chama POST /v1/accounts com o creatorId da pessoa', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.account.push(account('dra.julianasmile', 'rival', { display_name: 'Dra. Juliana', creator_id: 'p-rival' }))
    const user = await renderPage()

    const card = await screen.findByRole('article', { name: 'Dra. Juliana' })
    await user.click(within(card).getByRole('button', { name: '+ LinkedIn' }))
    await user.type(within(card).getByLabelText('Link do LinkedIn'), 'https://www.linkedin.com/in/juliana-smile')
    await user.click(within(card).getByRole('button', { name: 'Adicionar' }))

    await waitFor(() => expect(callsTo('POST', '/v1/accounts')).toHaveLength(1))
    expect(bodyOf(callsTo('POST', '/v1/accounts')[0]!)).toEqual({
      input: 'https://www.linkedin.com/in/juliana-smile',
      kind: 'rival',
      creatorId: 'p-rival',
    })
    // A conta nova aparece na mesma pessoa, que agora tem as duas redes.
    expect(await within(card).findByText('in/juliana-smile')).toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: '+ LinkedIn' })).not.toBeInTheDocument()
  })

  it('não há mais o formulário inline', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    await renderPage()

    await screen.findByRole('region', { name: 'Perfis de inspiração' })
    expect(screen.queryByLabelText('Nome do perfil (opcional)')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('@ ou links do perfil')).not.toBeInTheDocument()
  })

  it('o botão Adicionar perfis abre o drawer, também no estado vazio', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    const user = await renderPage()

    // Sem rivais: o botão fica dentro do estado vazio.
    const empty = (await screen.findByText('Adicione perfis de inspiração para comparar e achar ideias')).parentElement!
    await user.click(within(empty).getByRole('button', { name: 'Adicionar perfis' }))
    expect(await screen.findByRole('dialog', { name: 'Adicionar perfis de inspiração' })).toBeInTheDocument()
  })

  it('o botão Adicionar perfis fica embaixo da lista quando há rivais', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.account.push(account('dra.julianasmile', 'rival', { display_name: 'Dra. Juliana' }))
    const user = await renderPage()

    const section = await screen.findByRole('region', { name: 'Perfis de inspiração' })
    const card = await within(section).findByRole('article', { name: 'Dra. Juliana' })
    const button = within(section).getByRole('button', { name: 'Adicionar perfis' })
    expect(card.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await user.click(button)
    expect(await screen.findByRole('dialog', { name: 'Adicionar perfis de inspiração' })).toBeInTheDocument()
  })

  async function openDrawer() {
    db.account.push(account('clinicasorriso', 'own'))
    const user = await renderPage()
    await user.click(await screen.findByRole('button', { name: 'Adicionar perfis' }))
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar perfis de inspiração' })
    return { user, dialog }
  }
  const linesOf = (dialog: HTMLElement) => within(dialog).getAllByLabelText(/^Perfil \d+$/) as HTMLInputElement[]

  it('Enter cria linha nova focada; Backspace em linha vazia volta', async () => {
    const { user, dialog } = await openDrawer()

    await user.click(within(dialog).getByLabelText('Perfil 1'))
    await user.keyboard('@a{Enter}')
    expect(linesOf(dialog)).toHaveLength(2)
    expect(within(dialog).getByLabelText('Perfil 2')).toHaveFocus()

    // Sempre há uma linha vazia no fim: apagar a última vazia volta o foco e repõe uma só.
    await user.keyboard('{Backspace}')
    expect(linesOf(dialog).map((i) => i.value)).toEqual(['@a', ''])
    expect(within(dialog).getByLabelText('Perfil 1')).toHaveFocus()
  })

  it('Enter na última linha já vazia não empilha linhas vazias', async () => {
    const { user, dialog } = await openDrawer()

    await user.click(within(dialog).getByLabelText('Perfil 1'))
    await user.keyboard('@a{Enter}{Enter}{Enter}')
    expect(linesOf(dialog).map((i) => i.value)).toEqual(['@a', ''])
    expect(within(dialog).getByLabelText('Perfil 2')).toHaveFocus()
  })

  it('colar uma lista vira uma linha por perfil', async () => {
    const { user, dialog } = await openDrawer()

    await user.click(within(dialog).getByLabelText('Perfil 1'))
    await user.paste('@a\n@b, @c')
    expect(linesOf(dialog).map((i) => i.value)).toEqual(['@a', '@b', '@c', ''])
  })

  it('rede padrão vem do ?rede=', async () => {
    nav.search = 'rede=linkedin'
    const { dialog } = await openDrawer()

    const group = within(dialog).getByRole('radiogroup', { name: 'Rede' })
    expect(within(group).getByRole('radio', { name: 'LinkedIn' })).toBeChecked()
    expect(within(dialog).getByLabelText('Perfil 1')).toHaveAttribute('placeholder', 'linkedin.com/in/nome')
  })

  it('envia uma por vez sem nome nem pessoa', async () => {
    const { user, dialog } = await openDrawer()

    await user.click(within(dialog).getByLabelText('Perfil 1'))
    await user.keyboard('@a{Enter}@b')
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar 2 perfis' }))

    await waitFor(() => expect(callsTo('POST', '/v1/accounts')).toHaveLength(2))
    expect(callsTo('POST', '/v1/accounts').map(bodyOf)).toEqual([
      { input: '@a', kind: 'rival' },
      { input: '@b', kind: 'rival' },
    ])
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Adicionar perfis de inspiração' })).not.toBeInTheDocument())
    expect((await screen.findAllByText('2 perfis adicionados. Coletando os posts.')).length).toBeGreaterThan(0)
  })

  it('no LinkedIn, identificador puro é enviado como link', async () => {
    const { user, dialog } = await openDrawer()

    await user.click(within(dialog).getByRole('radio', { name: 'LinkedIn' }))
    await user.type(within(dialog).getByLabelText('Perfil 1'), 'juliana-smile')
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar 1 perfil' }))

    await waitFor(() => expect(callsTo('POST', '/v1/accounts')).toHaveLength(1))
    expect(bodyOf(callsTo('POST', '/v1/accounts')[0]!)).toEqual({
      input: 'https://www.linkedin.com/in/juliana-smile',
      kind: 'rival',
    })
  })

  it('falha parcial mantém só as que falharam, com o erro da api', async () => {
    db.account.push(account('b', 'rival'))
    const { user, dialog } = await openDrawer()

    await user.click(within(dialog).getByLabelText('Perfil 1'))
    await user.keyboard('@a{Enter}@b')
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar 2 perfis' }))

    await waitFor(() => expect(callsTo('POST', '/v1/accounts')).toHaveLength(2))
    expect(await within(dialog).findByText('Essa conta já foi adicionada')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Adicionar perfis de inspiração' })).toBeInTheDocument()
    expect(linesOf(dialog).map((i) => i.value)).toEqual(['@b', ''])
    expect((await screen.findAllByText('1 perfil adicionado. Coletando os posts.')).length).toBeGreaterThan(0)
  })

  it('trocar de rede limpa o erro da api das linhas', async () => {
    db.account.push(account('b', 'rival'))
    const { user, dialog } = await openDrawer()

    await user.type(within(dialog).getByLabelText('Perfil 1'), '@b')
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar 1 perfil' }))
    expect(await within(dialog).findByText('Essa conta já foi adicionada')).toBeInTheDocument()

    // Ida e volta: na volta a linha é válida de novo, então só o erro da api apareceria.
    await user.click(within(dialog).getByRole('radio', { name: 'LinkedIn' }))
    await user.click(within(dialog).getByRole('radio', { name: 'Instagram' }))
    expect(within(dialog).queryByText('Essa conta já foi adicionada')).not.toBeInTheDocument()
  })

  it('linha inválida bloqueia o envio e mostra o erro', async () => {
    const { user, dialog } = await openDrawer()

    await user.type(within(dialog).getByLabelText('Perfil 1'), 'instagram.com/p/x')
    await user.tab()
    expect(await within(dialog).findByText('Não reconhecemos esse perfil')).toBeInTheDocument()
    const submit = within(dialog).getByRole('button', { name: 'Adicionar 0 perfis' })
    expect(submit).toBeDisabled()
    await user.click(submit)
    expect(callsTo('POST', '/v1/accounts')).toHaveLength(0)
  })

  it('clicar duas vezes não duplica', async () => {
    const { user, dialog } = await openDrawer()

    await user.type(within(dialog).getByLabelText('Perfil 1'), '@a')
    const submit = within(dialog).getByRole('button', { name: 'Adicionar 1 perfil' })
    await user.dblClick(submit)

    await waitFor(() => expect(callsTo('POST', '/v1/accounts')).toHaveLength(1))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Adicionar perfis de inspiração' })).not.toBeInTheDocument())
    expect(callsTo('POST', '/v1/accounts')).toHaveLength(1)
  })

  it('remover a pessoa diz quantas contas e posts saem e chama DELETE /v1/creators/:id', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.account.push(
      account('dra.julianasmile', 'rival', { display_name: 'Dra. Juliana', creator_id: 'p-rival', posts: [{ count: 50 }] }),
    )
    db.account.push(
      account('juliana-smile', 'rival', {
        platform: 'linkedin',
        creator_id: 'p-rival',
        creator_name: 'Dra. Juliana',
        posts: [{ count: 12 }],
      }),
    )
    const user = await renderPage()

    const card = await screen.findByRole('article', { name: 'Dra. Juliana' })
    await user.click(within(card).getByRole('button', { name: 'Ações de Dra. Juliana' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Remover pessoa' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Remover Dra. Juliana?' })
    expect(dialog).toHaveTextContent('As 2 contas e os 62 posts coletados serão apagados')
    await user.click(within(dialog).getByRole('button', { name: 'Remover pessoa' }))

    await waitFor(() => expect(callsTo('DELETE', '/v1/creators/p-rival')).toHaveLength(1))
    await waitFor(() => expect(screen.queryByRole('article', { name: 'Dra. Juliana' })).not.toBeInTheDocument())
  })

  it('renomear a pessoa chama PATCH /v1/creators/:id', async () => {
    db.account.push(account('clinicasorriso', 'own'))
    db.account.push(account('dra.julianasmile', 'rival', { display_name: 'Dra. Juliana', creator_id: 'p-rival' }))
    const user = await renderPage()

    const card = await screen.findByRole('article', { name: 'Dra. Juliana' })
    await user.click(within(card).getByRole('button', { name: 'Renomear Dra. Juliana' }))
    const input = within(card).getByLabelText('Nome da pessoa')
    await user.clear(input)
    await user.type(input, 'Juliana Smile{Enter}')

    await waitFor(() => expect(callsTo('PATCH', '/v1/creators/p-rival')).toHaveLength(1))
    expect(bodyOf(callsTo('PATCH', '/v1/creators/p-rival')[0]!)).toEqual({ displayName: 'Juliana Smile' })
    expect(await screen.findByRole('article', { name: 'Juliana Smile' })).toBeInTheDocument()
  })

  it('Minha conta: sem LinkedIn mostra "Conectar LinkedIn"; own_exists mostra o texto da api', async () => {
    db.account.push(account('clinicasorriso', 'own', { creator_id: 'p-own' }))
    const user = await renderPage()

    const section = await screen.findByRole('region', { name: 'Minha conta' })
    await user.click(await within(section).findByRole('button', { name: 'Conectar LinkedIn' }))
    failOwnExists = true
    await user.type(within(section).getByLabelText('Link do seu LinkedIn'), 'linkedin.com/in/ana')
    await user.click(within(section).getByRole('button', { name: 'Conectar' }))

    expect(await within(section).findByText('já existe uma conta própria no LinkedIn; remova-a antes')).toBeInTheDocument()
    expect(bodyOf(callsTo('POST', '/v1/accounts')[0]!)).toEqual({ input: 'linkedin.com/in/ana', kind: 'own', creatorId: 'p-own' })
  })

  it('Minha conta: com Instagram e LinkedIn mostra um bloco por rede e o perfil do LinkedIn', async () => {
    db.account.push(account('clinicasorriso', 'own', { creator_id: 'p-own' }))
    db.account.push(
      account('ana-silva', 'own', {
        platform: 'linkedin',
        creator_id: 'p-own',
        display_name: 'Ana Silva',
        category: 'Head de Growth na Acme',
        bio: 'Ajudo empresas a crescer.',
        platform_data: { experience: [{ position: 'Head de Growth', companyName: 'Acme', duration: '3 anos', startDate: 'jan 2023', endDate: 'Present', description: null }] },
      }),
    )

    const user = await renderPage()

    const section = await screen.findByRole('region', { name: 'Minha conta' })
    expect(await within(section).findByText('@clinicasorriso')).toBeInTheDocument()
    // Sem bloco por rede e sem o perfil aberto: a linha é só o resumo.
    expect(within(section).queryByRole('group')).not.toBeInTheDocument()
    expect(within(section).queryByText('Ajudo empresas a crescer.')).not.toBeInTheDocument()
    expect(within(section).queryByRole('button', { name: 'Conectar LinkedIn' })).not.toBeInTheDocument()

    await user.click(within(section).getByRole('button', { name: 'in/ana-silva' }))
    const drawer = await screen.findByRole('dialog', { name: 'in/ana-silva' })
    expect(within(drawer).getByText('Head de Growth na Acme')).toBeInTheDocument()
    expect(within(drawer).getByText('Ajudo empresas a crescer.')).toBeInTheDocument()
    expect(within(drawer).getByText('Head de Growth · Acme')).toBeInTheDocument()
    const own = db.account.find((a) => a.handle === 'ana-silva')!
    expect(within(drawer).getByRole('link', { name: /Ver posts na Biblioteca/ })).toHaveAttribute(
      'href',
      `/biblioteca?aba=meus&conta=${own.id}`,
    )
  })
})
