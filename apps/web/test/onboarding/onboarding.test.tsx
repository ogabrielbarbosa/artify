import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Router falso com a query da URL observável: `replace('/onboarding?passo=2')` re-renderiza a tela. */
const nav = vi.hoisted(() => {
  let search = ''
  const listeners = new Set<() => void>()
  return {
    getSearch: () => search,
    setSearch(next: string) {
      search = next
      listeners.forEach((l) => l())
    },
    subscribe(l: () => void) {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    push: vi.fn(),
    replace: vi.fn(),
  }
})
vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react')
  return {
    usePathname: () => '/onboarding',
    useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(nav.subscribe, nav.getSearch)),
  }
})

type Row = Record<string, unknown>
/** "Banco" lido pelo Supabase falso; a api falsa (fetch) escreve nele. */
const db = vi.hoisted(() => ({
  account: [] as Row[],
  filters: [] as [string, string, unknown][],
  failTable: null as string | null,
}))

vi.mock('../../src/lib/supabase-browser', () => {
  function builder(table: string) {
    const eqs: [string, unknown][] = []
    const b = {
      select: () => b,
      eq: (col: string, value: unknown) => {
        eqs.push([col, value])
        db.filters.push([table, col, value])
        return b
      },
      in: () => b,
      order: () => b,
      limit: () => b,
      maybeSingle: async () => ({ data: null, error: null }),
      then: (resolve: (r: { data: Row[]; error: null }) => unknown) => {
        const rows = (db[table as 'account'] ?? []).filter((r) =>
          eqs.every(([col, v]) => col === 'company_id' || r[col] === v),
        )
        if (db.failTable === table) return Promise.resolve({ data: null, error: new Error('boom') }).then(resolve as never)
        return Promise.resolve({ data: rows, error: null }).then(resolve)
      },
    }
    return b
  }
  return {
    getSupabaseBrowser: () => ({
      auth: {
        getSession: async () => ({ data: { session: { access_token: 'tok' } }, error: null }),
        refreshSession: async () => ({ data: { session: null }, error: new Error('no') }),
        signOut: async () => ({ error: null }),
      },
      from: (table: string) => builder(table),
    }),
  }
})

import OnboardingPage from '../../src/app/onboarding/page'
import { setActingCompany } from '../../src/lib/api'

const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

let ownAccount: { id: string; handle: string; status: string } | null = null
/** F — `/v1/connections/availability`: sem ela (404) os cartões caem no modo limitado. */
let oauthAvailable = false
let seq = 0

function accountRow(handle: string, kind: string): Row {
  seq += 1
  return {
    id: `a-${seq}`,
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
    created_at: new Date(2026, 9, 15, 10, seq).toISOString(),
    last_synced_at: null,
    snapshots: [],
    jobs: [{ id: `j-${seq}`, kind: 'ingest_account', status: 'queued', progress: 0, total: null, error: null, created_at: new Date(2026, 9, 15, 10, seq).toISOString() }],
    posts: [{ count: 0 }],
  }
}

/** api falsa: as mesmas regras de normalização do core para o que os testes digitam. */
async function api(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input))
  const method = init?.method ?? 'GET'
  const body = init?.body ? (JSON.parse(String(init.body)) as Row) : {}
  const route = `${method} ${url.pathname}`

  if (route === 'GET /v1/me') {
    return json(200, {
      user: { id: 'u-1', email: 'ana@clinica.com', name: 'Ana', isPlatformAdmin: false },
      company: { id: 'c-1', name: 'Clínica Sorriso', niche: null },
      actingAsAdmin: false,
      companies: [],
      ownAccount,
    })
  }
  if (route === 'GET /v1/connections/availability' && oauthAvailable)
    return json(200, { instagram: true, linkedin: true, media: false })
  if (route === 'POST /v1/connections/instagram/start')
    return json(201, { authorizeUrl: 'https://www.instagram.com/oauth/authorize?state=x', nonce: 'n-1' })
  if (route === 'PATCH /v1/company') return json(200, { company: { id: 'c-1', name: 'Clínica Sorriso', niche: body.niche } })
  if (route === 'POST /v1/accounts') {
    const raw = String(body.input).trim()
    const li = /linkedin\.com\/in\/([^/?#]+)/i.exec(raw)
    const handle = (li ? li[1]! : raw.replace(/^@/, '')).toLowerCase()
    if (!/^[a-z0-9._-]{1,100}$/.test(handle)) return json(400, { error: 'invalid_handle' })
    if (db.account.some((a) => a.handle === handle)) return json(409, { error: 'account_exists' })
    const row: Row = { ...accountRow(handle, String(body.kind)), platform: li ? 'linkedin' : 'instagram' }
    db.account.push(row)
    if (body.kind === 'own') ownAccount = { id: String(row.id), handle, status: 'active' }
    return json(201, { account: { id: row.id, handle, kind: body.kind, status: 'active', companyId: 'c-1' }, jobId: 'j' })
  }
  if (method === 'DELETE' && url.pathname.startsWith('/v1/accounts/')) {
    const id = url.pathname.split('/').pop()
    db.account = db.account.filter((a) => a.id !== id)
    return new Response(null, { status: 204 })
  }
  return json(404, { error: 'not_found' })
}

function callsTo(method: string, path: string) {
  return fetchMock.mock.calls.filter(([u, i]) => new URL(String(u)).pathname === path && (i?.method ?? 'GET') === method)
}
const bodyOf = (call: Parameters<typeof fetch>) => JSON.parse(String(call[1]!.body)) as Row

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://api.test')
  fetchMock.mockImplementation(api)
  vi.stubGlobal('fetch', fetchMock)
  setActingCompany(null)
  ownAccount = null
  oauthAvailable = false
  seq = 0
  db.account = []
  db.filters = []
  db.failTable = null
  nav.push.mockReset()
  nav.replace.mockReset()
  nav.setSearch('')
  nav.replace.mockImplementation((href: string) => {
    const url = new URL(href, 'http://web.test')
    if (url.pathname === '/onboarding') act(() => nav.setSearch(url.search))
  })
})

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function renderOnboarding() {
  const user = userEvent.setup()
  render(<OnboardingPage />)
  await screen.findByRole('heading', { name: 'Conecte suas redes' })
  return user
}

/** F — modo limitado de uma rede no passo 1: o campo do cartão e "Acompanhar". */
async function follow(user: ReturnType<typeof userEvent.setup>, network: 'Instagram' | 'LinkedIn', value: string) {
  const card = await screen.findByRole('region', { name: network })
  await user.type(within(card).getByLabelText(network === 'Instagram' ? '@ do seu Instagram' : 'Link do seu LinkedIn'), value)
  await user.click(within(card).getByRole('button', { name: 'Acompanhar' }))
}

async function passStep1(user: ReturnType<typeof userEvent.setup>) {
  await follow(user, 'Instagram', '@clinicasorriso')
  await screen.findByRole('button', { name: '@clinicasorriso' })
  await user.click(screen.getByRole('button', { name: 'Continuar' }))
  await screen.findByRole('heading', { name: 'Seus perfis de inspiração' })
}

describe('Onboarding', () => {
  it('passo 1 avança só com o LinkedIn (sem Instagram)', async () => {
    const user = await renderOnboarding()
    await follow(user, 'LinkedIn', 'https://www.linkedin.com/in/maria-silva')
    await screen.findByRole('button', { name: 'in/maria-silva' })
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await screen.findByRole('heading', { name: 'Seus perfis de inspiração' })

    expect(callsTo('POST', '/v1/accounts')).toHaveLength(1)
    expect(bodyOf(callsTo('POST', '/v1/accounts')[0]!)).toEqual({
      input: 'https://www.linkedin.com/in/maria-silva',
      kind: 'own',
    })
  })

  it('passo 1 com Instagram e LinkedIn adiciona as duas contas próprias', async () => {
    const user = await renderOnboarding()
    await follow(user, 'Instagram', '@clinicasorriso')
    await screen.findByRole('button', { name: '@clinicasorriso' })
    await follow(user, 'LinkedIn', 'linkedin.com/in/maria-silva')
    await screen.findByRole('button', { name: 'in/maria-silva' })
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await screen.findByRole('heading', { name: 'Seus perfis de inspiração' })
    expect(callsTo('POST', '/v1/accounts').map(bodyOf)).toEqual([
      { input: '@clinicasorriso', kind: 'own' },
      { input: 'linkedin.com/in/maria-silva', kind: 'own' },
    ])
  })

  it('passo 1 sem nenhuma rede pede ao menos uma', async () => {
    const user = await renderOnboarding()
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(await screen.findByText('Conecte ou informe ao menos uma rede: Instagram ou LinkedIn')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Conecte suas redes' })).toBeInTheDocument()
    expect(callsTo('POST', '/v1/accounts')).toHaveLength(0)
  })

  it('passo 2 aceita o link do LinkedIn de um rival', async () => {
    const user = await renderOnboarding()
    await passStep1(user)
    await user.type(screen.getByLabelText('Adicionar perfil de inspiração'), 'https://www.linkedin.com/in/joao-rival')
    await user.click(screen.getByRole('button', { name: 'Adicionar' }))
    const list = await screen.findByRole('list', { name: 'Perfis adicionados' })
    expect(await within(list).findByText('in/joao-rival')).toBeInTheDocument()
    expect(bodyOf(callsTo('POST', '/v1/accounts')[1]!)).toEqual({
      input: 'https://www.linkedin.com/in/joao-rival',
      kind: 'rival',
    })
  })

  it('passo 1 com @ inválido mostra "Esse @ ou link não parece válido"', async () => {
    const user = await renderOnboarding()
    await follow(user, 'Instagram', 'clinica sorriso!!')

    expect(await screen.findByText('Esse @ ou link não parece válido')).toBeInTheDocument()
    expect(screen.getByLabelText('@ do seu Instagram')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('heading', { name: 'Conecte suas redes' })).toBeInTheDocument()
  })

  // F — o passo 1 conecta pela API oficial; a volta do OAuth é o próprio passo 1.
  it('passo 1 com o OAuth disponível: Conectar com Instagram volta para /onboarding?passo=1', async () => {
    oauthAvailable = true
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    const user = await renderOnboarding()
    await user.click(await screen.findByRole('button', { name: 'Conectar com Instagram' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://www.instagram.com/oauth/authorize?state=x'))
    expect(bodyOf(callsTo('POST', '/v1/connections/instagram/start')[0]!)).toEqual({ returnTo: '/onboarding?passo=1' })
    // Com o OAuth disponível não há modo limitado: a única entrada é a conexão oficial.
    expect(screen.queryByLabelText('@ do seu Instagram')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Acompanhar pelo @/ })).not.toBeInTheDocument()
  })

  it('passo 1 adiciona conta own (sem nicho), depois mostra o passo 2', async () => {
    const user = await renderOnboarding()
    // O nicho mudou para o passo 3 (Seu negócio).
    expect(screen.queryByLabelText(/Nicho/)).not.toBeInTheDocument()
    await passStep1(user)

    const [add] = callsTo('POST', '/v1/accounts')
    expect(bodyOf(add!)).toEqual({ input: '@clinicasorriso', kind: 'own' })
    // A company vai explícita, do workspace.
    expect(new Headers(add![1]!.headers).get('x-company-id')).toBe('c-1')
    expect(callsTo('PATCH', '/v1/company')).toHaveLength(0)
    expect(screen.getByText('PASSO 2 DE 5')).toBeInTheDocument()
    // Segue sem esperar a coleta e sem sair do onboarding (agora já há conta própria).
    expect(nav.replace).toHaveBeenCalledWith('/onboarding?passo=2')
    expect(nav.replace).not.toHaveBeenCalledWith('/dashboard')
  })

  it('passo 2 adiciona e remove rival; Pular vai ao passo 3', async () => {
    const user = await renderOnboarding()
    await passStep1(user)

    await user.type(screen.getByLabelText('Adicionar perfil de inspiração'), '@dr.paulo.odonto')
    await user.click(screen.getByRole('button', { name: 'Adicionar' }))
    const list = await screen.findByRole('list', { name: 'Perfis adicionados' })
    expect(await within(list).findByText('@dr.paulo.odonto')).toBeInTheDocument()
    expect(screen.getByText('1 perfil adicionado')).toBeInTheDocument()
    expect(bodyOf(callsTo('POST', '/v1/accounts')[1]!)).toEqual({ input: '@dr.paulo.odonto', kind: 'rival' })
    // A lista lê só os rivais da company do workspace.
    expect(db.filters).toContainEqual(['account', 'company_id', 'c-1'])
    expect(db.filters).toContainEqual(['account', 'kind', 'rival'])

    await user.type(screen.getByLabelText('Adicionar perfil de inspiração'), 'dr.paulo.odonto')
    await user.click(screen.getByRole('button', { name: 'Adicionar' }))
    expect(await screen.findByText('Essa conta já foi adicionada')).toBeInTheDocument()

    // A própria conta não entra como rival (nem pelo link).
    await user.clear(screen.getByLabelText('Adicionar perfil de inspiração'))
    await user.type(screen.getByLabelText('Adicionar perfil de inspiração'), 'instagram.com/ClinicaSorriso')
    await user.click(screen.getByRole('button', { name: 'Adicionar' }))
    expect(await screen.findByText('Essa é a sua conta')).toBeInTheDocument()
    // own + rival + rival duplicado; a própria não chega à api.
    expect(callsTo('POST', '/v1/accounts')).toHaveLength(3)
    await user.clear(screen.getByLabelText('Adicionar perfil de inspiração'))

    await user.click(screen.getByRole('button', { name: 'Remover @dr.paulo.odonto' }))
    await waitFor(() => expect(screen.queryByText('@dr.paulo.odonto')).not.toBeInTheDocument())
    expect(callsTo('DELETE', '/v1/accounts/a-2')).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Pular esta etapa' }))
    await screen.findByRole('heading', { name: 'Seu negócio' })
    expect(nav.replace).toHaveBeenCalledWith('/onboarding?passo=3')
    expect(nav.push).not.toHaveBeenCalledWith('/dashboard')
  })

  it('Continuar no passo 2 leva ao passo 3 (Seu negócio)', async () => {
    const user = await renderOnboarding()
    await passStep1(user)
    await screen.findByRole('heading', { name: 'Seus perfis de inspiração' })

    // Voltar retorna ao passo anterior.
    await user.click(screen.getByRole('button', { name: 'Voltar' }))
    await screen.findByRole('heading', { name: 'Conecte suas redes' })
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await screen.findByRole('heading', { name: 'Seus perfis de inspiração' })

    // Sem passo de subreddits; o passo 2 não conclui mais, segue para o perfil de negócio.
    expect(screen.queryByText('Subreddits')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Concluir' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await screen.findByRole('heading', { name: 'Seu negócio' })
    expect(screen.getByText('PASSO 3 DE 5')).toBeInTheDocument()
    expect(nav.push).not.toHaveBeenCalledWith('/dashboard')
  })

  it('quem já tem conta própria vai para o Dashboard', async () => {
    ownAccount = { id: 'a-0', handle: 'clinicasorriso', status: 'active' }
    render(<OnboardingPage />)
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/dashboard'))
    expect(screen.queryByRole('heading', { name: 'Conecte suas redes' })).not.toBeInTheDocument()
  })

  it('?passo=2 com conta própria fica no passo 2; Voltar mostra a conta já salva sem duplicar', async () => {
    ownAccount = { id: 'a-0', handle: 'clinicasorriso', status: 'active' }
    db.account.push({ ...accountRow('clinicasorriso', 'own'), id: 'a-0' })
    nav.setSearch('?passo=2')
    const user = userEvent.setup()
    render(<OnboardingPage />)
    await screen.findByRole('heading', { name: 'Seus perfis de inspiração' })

    await user.click(screen.getByRole('button', { name: 'Voltar' }))
    await screen.findByRole('heading', { name: 'Conecte suas redes' })
    expect(await screen.findByRole('button', { name: '@clinicasorriso' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await screen.findByRole('heading', { name: 'Seus perfis de inspiração' })
    expect(callsTo('POST', '/v1/accounts')).toHaveLength(0)
    expect(nav.replace).not.toHaveBeenCalledWith('/dashboard')
  })

  it('passo fora de 1–5 é limitado ao último', async () => {
    nav.setSearch('?passo=9')
    render(<OnboardingPage />)
    expect(await screen.findByRole('heading', { name: 'Seu assistente' })).toBeInTheDocument()
    expect(screen.getByText('PASSO 5 DE 5')).toBeInTheDocument()
  })

  // O query client do app repete 2× erros que não são da api (≈3 s de espera) antes de falhar.
  it('erro ao carregar os rivais aparece na tela', { timeout: 10_000 }, async () => {
    nav.setSearch('?passo=2')
    db.failTable = 'account'
    render(<OnboardingPage />)
    expect(
      await screen.findByText('Não conseguimos carregar seus perfis de inspiração. Recarregue a página.', {}, { timeout: 8000 }),
    ).toBeInTheDocument()
  })

  it('com erro, o helper do @ aparece uma vez só', async () => {
    const user = await renderOnboarding()
    await follow(user, 'Instagram', 'clinica sorriso!!')
    await screen.findByText('Esse @ ou link não parece válido')
    // F — o campo do cartão troca o helper pelo erro: nunca os dois repetidos.
    expect(screen.queryAllByText('Aceita @usuario, nome do perfil ou link (instagram.com/usuario).').length).toBeLessThanOrEqual(1)
  })
})
