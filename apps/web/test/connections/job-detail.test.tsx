import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// I — detalhe de uma coleta: cabeçalho, cancelar, itens e bruto.

vi.mock('next/navigation', () => ({
  usePathname: () => '/conexoes/coletas/x',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(''),
}))

type Row = Record<string, unknown>
const db = vi.hoisted(() => ({ job: [] as Row[], job_item: [] as Row[] }))

vi.mock('../../src/lib/supabase-browser', () => {
  function builder(table: string) {
    const eqs: [string, unknown][] = []
    const ins: [string, unknown[]][] = []
    const rows = () =>
      ((db as Record<string, Row[]>)[table] ?? []).filter(
        (r) => eqs.every(([c, v]) => r[c] === v) && ins.every(([c, vs]) => vs.includes(r[c])),
      )
    const b = {
      select: () => b,
      eq: (c: string, v: unknown) => (eqs.push([c, v]), b),
      in: (c: string, vs: unknown[]) => (ins.push([c, vs]), b),
      order: () => b,
      limit: () => b,
      maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
      then: (resolve: (r: { data: Row[]; error: null }) => unknown) => Promise.resolve({ data: rows(), error: null }).then(resolve),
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

import { JobDetail } from '../../src/components/connections/JobDetail'
import { AppProviders } from '../../src/components/shell/AppShell'
import { setActingCompany } from '../../src/lib/api'

const JOB_ID = '11111111-1111-4111-8111-111111111111'
const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let cancelStatus = 200

async function api(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input))
  const route = `${init?.method ?? 'GET'} ${url.pathname}`
  if (route === 'GET /v1/me') {
    return json(200, {
      user: { id: 'u-1', email: 'ana@clinica.com', name: 'Ana', isPlatformAdmin: false },
      company: { id: 'c-1', name: 'Clínica', niche: null },
      actingAsAdmin: false,
      companies: [],
      ownAccount: { id: 'a-1', handle: 'ogabarbosa', status: 'active' },
    })
  }
  if (route === `POST /v1/jobs/${JOB_ID}/cancel`) {
    if (cancelStatus !== 200) return json(cancelStatus, { error: 'not_cancelable' })
    db.job[0]!.status = 'canceled'
    db.job[0]!.canceled_at = new Date().toISOString()
    return json(200, { id: JOB_ID, status: 'canceled' })
  }
  return json(404, { error: 'not_found' })
}

function job(over: Row = {}): Row {
  return {
    id: JOB_ID,
    company_id: 'c-1',
    kind: 'sync_account',
    status: 'running',
    progress: 1,
    total: 3,
    error: null,
    origin: 'web',
    origin_detail: null,
    account_id: 'a-1',
    created_at: new Date().toISOString(),
    started_at: new Date().toISOString(),
    finished_at: null,
    canceled_at: null,
    account: { handle: 'ogabarbosa' },
    ...over,
  }
}

function item(position: number, fate: string, over: Row = {}): Row {
  return {
    id: `i-${position}`,
    company_id: 'c-1',
    job_id: JOB_ID,
    position,
    external_id: `SC${position}`,
    fate,
    raw: { shortCode: `SC${position}`, caption: `Legenda bruta ${position}`, url: `https://instagram.com/p/SC${position}/` },
    source: 'apify',
    created_at: new Date().toISOString(),
    post: null,
    ...over,
  }
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://api.test')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://supabase.test')
  fetchMock.mockImplementation(api)
  vi.stubGlobal('fetch', fetchMock)
  setActingCompany(null)
  cancelStatus = 200
  db.job = [job()]
  db.job_item = [
    item(0, 'new', {
      post: { id: 'p-0', thumbnail_url: null, caption: 'Post novo gravado', url: 'https://instagram.com/p/SC0/', analysis_status: 'failed', analysis_error: 'no_media' },
    }),
    item(1, 'existing', {
      post: { id: 'p-1', thumbnail_url: null, caption: 'Post antigo', url: null, analysis_status: 'done', analysis_error: null },
    }),
    item(2, 'skipped_pinned'),
  ]
})

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

function renderDetail() {
  const user = userEvent.setup()
  render(
    <AppProviders>
      <JobDetail id={JOB_ID} />
    </AppProviders>,
  )
  return user
}

describe('JobDetail', () => {
  it('cabeçalho com tipo, conta, status e progresso; itens com contadores, destino e análise', async () => {
    renderDetail()
    expect(await screen.findByRole('heading', { name: 'Atualização · @ogabarbosa' })).toBeInTheDocument()
    expect(screen.getByText('Em andamento')).toBeInTheDocument()
    expect(screen.getByText('1 de 3')).toBeInTheDocument()
    expect(await screen.findByText('3 itens: 1 novo, 1 já existia, 1 descartado')).toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'Itens da coleta' })
    const rows = within(list).getAllByRole('listitem')
    expect(within(rows[0]!).getByText('Post novo gravado')).toBeInTheDocument()
    expect(within(rows[0]!).getByText('Novo')).toBeInTheDocument()
    expect(within(rows[0]!).getByText('O Instagram não entregou a mídia deste post.')).toBeInTheDocument()
    expect(within(rows[1]!).getByText('Já existia')).toBeInTheDocument()
    // Descartado não tem post: legenda vem do bruto.
    expect(within(rows[2]!).getByText('Legenda bruta 2')).toBeInTheDocument()
    expect(within(rows[2]!).getByText('Fixado antigo')).toBeInTheDocument()
  })

  it('filtro por destino mostra só os descartados', async () => {
    const user = renderDetail()
    await screen.findByText('3 itens: 1 novo, 1 já existia, 1 descartado')
    await user.click(screen.getByRole('radio', { name: 'Descartados' }))
    const rows = within(screen.getByRole('list', { name: 'Itens da coleta' })).getAllByRole('listitem')
    expect(rows).toHaveLength(1)
    expect(within(rows[0]!).getByText('Legenda bruta 2')).toBeInTheDocument()
  })

  it('"Ver bruto" abre o JSON do item', async () => {
    const user = renderDetail()
    await user.click(await screen.findByRole('button', { name: 'Ver bruto de SC2' }))
    const dialog = await screen.findByRole('dialog', { name: 'Bruto do item' })
    expect(within(dialog).getByLabelText('JSON do item').textContent).toContain('"caption": "Legenda bruta 2"')
    expect(within(dialog).getByRole('link', { name: /Abrir na rede/ })).toHaveAttribute('href', 'https://instagram.com/p/SC2/')
  })

  it('cancelar pede confirmação inline e chama a api', async () => {
    const user = renderDetail()
    await user.click(await screen.findByRole('button', { name: 'Cancelar coleta' }))
    expect(screen.getByText('Parar esta coleta? O que já veio fica; os posts sem análise ficam pendentes.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Parar coleta' }))
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(([u, i]) => new URL(String(u)).pathname === `/v1/jobs/${JOB_ID}/cancel` && i?.method === 'POST'),
      ).toHaveLength(1),
    )
    expect(await screen.findByText('Cancelada')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancelar coleta' })).not.toBeInTheDocument()
  })

  it('409 not_cancelable mostra que a coleta já terminou', async () => {
    cancelStatus = 409
    const user = renderDetail()
    await user.click(await screen.findByRole('button', { name: 'Cancelar coleta' }))
    await user.click(screen.getByRole('button', { name: 'Parar coleta' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Esta coleta já terminou.')
  })

  it('job fechado ou de kind não cancelável não mostra o botão', async () => {
    db.job = [job({ status: 'succeeded', progress: 3, finished_at: new Date().toISOString() })]
    renderDetail()
    await screen.findByText('Concluído')
    expect(screen.queryByRole('button', { name: 'Cancelar coleta' })).not.toBeInTheDocument()
  })

  it('kind sem itens mostra o aviso', async () => {
    db.job = [job({ kind: 'sync_profile', total: null })]
    renderDetail()
    expect(await screen.findByText('Esta coleta não guarda itens.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancelar coleta' })).toBeInTheDocument()
  })

  it('job inexistente mostra "não encontrada"', async () => {
    db.job = []
    renderDetail()
    expect(await screen.findByText('Coleta não encontrada.')).toBeInTheDocument()
  })
})
