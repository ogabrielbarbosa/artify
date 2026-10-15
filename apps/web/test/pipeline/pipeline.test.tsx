import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), params: new URLSearchParams() }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/pipeline',
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
  useSearchParams: () => nav.params,
}))

/**
 * O jsdom não tem layout, então o arraste de verdade não roda: o DndContext real fica, mas os
 * handlers de cada contexto (pelo `id`: 'board', 'slides', 'beats') ficam à mão para o teste.
 */
type DndProps = ComponentProps<typeof import('@dnd-kit/core').DndContext>
const dnd = vi.hoisted(() => ({ contexts: {} as Record<string, DndProps> }))
vi.mock('@dnd-kit/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('@dnd-kit/core')>()
  function DndContext(props: DndProps) {
    if (props.id) dnd.contexts[props.id] = props
    return <real.DndContext {...props} />
  }
  return { ...real, DndContext }
})

type Row = Record<string, unknown>
const db = vi.hoisted(() => ({ tables: {} as Record<string, Row[]>, filters: [] as [string, string, unknown][] }))

vi.mock('../../src/lib/supabase-browser', () => {
  const read = (r: Row, path: string): unknown =>
    path.split('.').reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Row)[k] : undefined), r)
  function builder(table: string) {
    const preds: ((r: Row) => boolean)[] = []
    const sorts: [string, boolean][] = []
    const b = {
      select: () => b,
      eq: (col: string, value: unknown) => {
        db.filters.push([table, col, value])
        if (col !== 'company_id') preds.push((r) => read(r, col) === value)
        return b
      },
      not: (col: string) => {
        preds.push((r) => read(r, col) != null)
        return b
      },
      gt: () => b,
      order: (col: string, opts?: { ascending?: boolean }) => {
        sorts.push([col, opts?.ascending !== false])
        return b
      },
      limit: () => b,
      then: (resolve: (r: { data: Row[]; error: null }) => unknown) => {
        const rows = (db.tables[table] ?? []).filter((r) => preds.every((p) => p(r)))
        const [sort] = sorts
        if (sort) {
          const [col, asc] = sort
          const cmp = (x: unknown, y: unknown) =>
            typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
          rows.sort((a, z) => cmp(a[col], z[col]) * (asc ? 1 : -1))
        }
        // Cópia: o "banco" muda por fora (ChatGPT editando) sem mexer no que a tela já leu.
        return Promise.resolve({ data: structuredClone(rows), error: null }).then(resolve)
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

import PipelinePage from '../../src/app/(app)/pipeline/page'
import { AppProviders } from '../../src/components/shell/AppShell'
import { setActingCompany } from '../../src/lib/api'

const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const CREATED = '2026-10-14T10:00:00.000Z'

function card(n: number, over: Row = {}): Row {
  return {
    id: id(n),
    company_id: 'c-1',
    title: `Card ${n}`,
    format: 'reel',
    status: 'idea',
    position: n,
    source_type: 'free',
    origin: 'web',
    origin_detail: null,
    created_at: CREATED,
    updated_at: CREATED,
    source_post_id: null,
    source_reddit_post_id: null,
    published_post_id: null,
    source_post: null,
    source_reddit: null,
    published_post: null,
    content: { spoken_hook: null, on_screen_hook: null, beats: [], cta: null, recording_notes: null },
    ...over,
  }
}

/** A api falsa: PATCH respeita `expectedUpdatedAt` contra o `updated_at` do "banco". */
/** Controles da api falsa: segurar o PATCH (salvamento em andamento) ou fazê-lo falhar. */
const ctl = { patchGate: null as Promise<void> | null, patchFails: false }

async function api(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input))
  const method = init?.method ?? 'GET'
  const body = init?.body ? (JSON.parse(String(init.body)) as Row) : {}
  if (method === 'GET' && url.pathname === '/v1/me') {
    return json(200, {
      user: { id: 'u-1', email: 'ana@clinica.com', name: 'Ana', isPlatformAdmin: false },
      company: { id: 'c-1', name: 'Clínica Sorriso', niche: null },
      actingAsAdmin: false,
      ownAccount: { id: 'a-own', handle: 'clinicasorriso', status: 'active' },
    })
  }
  if (method === 'POST' && url.pathname === '/v1/pipeline') {
    const row = card(99, { title: body.title, format: body.format, status: body.status ?? 'idea', content: body.content ?? {} })
    db.tables.pipeline_card!.push(row)
    return json(201, { card: { ...row, updatedAt: row.updated_at } })
  }
  const m = url.pathname.match(/^\/v1\/pipeline\/([^/]+)(\/move)?$/)
  if (m) {
    const row = db.tables.pipeline_card!.find((r) => r.id === m[1])
    if (!row) return json(404, { error: 'not_found' })
    if (m[2]) {
      const pos = (cid: unknown) => db.tables.pipeline_card!.find((r) => r.id === cid)?.position as number | undefined
      const before = pos(body.beforeCardId)
      const after = pos(body.afterCardId)
      row.status = body.status
      row.position =
        before !== undefined && after !== undefined ? (before + after) / 2 : before !== undefined ? before + 1 : after !== undefined ? after - 1 : -1
      return json(200, { card: { ...row, updatedAt: row.updated_at } })
    }
    if (method === 'PATCH') {
      if (ctl.patchGate) await ctl.patchGate
      if (ctl.patchFails) return json(500, { error: 'internal' })
      if (body.expectedUpdatedAt !== undefined && body.expectedUpdatedAt !== row.updated_at) {
        return json(409, { error: 'conflict' })
      }
      const updatedAt = new Date(Date.parse(String(row.updated_at)) + 1000).toISOString()
      row.updated_at = updatedAt
      if (body.format) {
        row.format = body.format
        row.content = body.content ?? {}
      } else if (body.content) row.content = { ...(row.content as Row), ...(body.content as Row) }
      return json(200, { card: { ...row, updatedAt } })
    }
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
  db.tables = { pipeline_card: [], post: [] }
  db.filters = []
  dnd.contexts = {}
  ctl.patchGate = null
  ctl.patchFails = false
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
      <PipelinePage />
    </AppProviders>,
  )
  // Com o editor aberto, o resto da página fica aria-hidden (modal).
  await screen.findByRole('heading', { name: 'Pipeline', hidden: true })
  return user
}

const column = (name: string) => screen.getByRole('region', { name })
const findColumn = (name: string) => screen.findByRole('region', { name })

/**
 * Arrasta pelos handlers do DndContext: início, passagem sobre `overId` e soltura sobre `endOverId`
 * (depois de trocar de coluna, o card fica sob o ponteiro: solta sobre ele mesmo).
 */
function drag(contextId: string, activeId: string, overId: string, endOverId = overId) {
  const active = { id: activeId } as never
  act(() => dnd.contexts[contextId]!.onDragStart?.({ active } as never))
  act(() => dnd.contexts[contextId]!.onDragOver?.({ active, over: { id: overId } } as never))
  act(() => dnd.contexts[contextId]!.onDragEnd?.({ active, over: { id: endOverId } } as never))
}

describe('Pipeline — quadro', () => {
  it('mover card para Roteiro chama move com status script e vizinhos', async () => {
    db.tables.pipeline_card!.push(
      card(1, { title: 'Ideia solta' }),
      card(2, { status: 'script', title: 'Roteiro A', position: 1 }),
      card(3, { status: 'script', title: 'Roteiro B', position: 2 }),
    )
    await renderPage()
    expect(within(await findColumn('Ideia')).getByText('Ideia solta')).toBeInTheDocument()
    // RLS é teto, não filtro: a leitura do quadro filtra pela company do workspace.
    expect(db.filters).toContainEqual(['pipeline_card', 'company_id', 'c-1'])

    // Leva o card de Ideia até o "Roteiro B": entra entre A (acima) e B (abaixo).
    drag('board', id(1), id(3), id(1))

    await waitFor(() => expect(callsTo('POST', `/v1/pipeline/${id(1)}/move`)).toHaveLength(1))
    expect(bodyOf(callsTo('POST', `/v1/pipeline/${id(1)}/move`)[0]!)).toEqual({
      status: 'script',
      beforeCardId: id(2),
      afterCardId: id(3),
    })
    // Otimista: já está na coluna nova, entre os dois.
    const titles = within(column('Roteiro')).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(titles).toEqual(['Roteiro A', 'Ideia solta', 'Roteiro B'])
  })

  it('soltar em Publicado sem post ligado abre o seletor de post', async () => {
    db.tables.pipeline_card!.push(card(1, { status: 'ready', title: 'Pronto pra gravar' }))
    db.tables.post!.push({
      id: id(90),
      caption: 'Meu reel novo\ncom legenda',
      posted_at: '2026-10-15T09:00:00.000Z',
      views: 3104,
      format: 'reel',
      thumbnail_url: null,
      account: { kind: 'own' },
    })
    await renderPage()
    expect(within(await findColumn('Pronto para gravar')).getByText('Pronto pra gravar')).toBeInTheDocument()

    drag('board', id(1), 'column:published')

    // Não move: abre o editor já no seletor de post.
    const picker = await screen.findByRole('dialog', { name: 'Selecionar post publicado' })
    expect(await within(picker).findByRole('option', { name: /Meu reel novo/ })).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Pronto pra gravar' })).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/move'))).toBe(false)
    expect(nav.replace).toHaveBeenCalledWith(`/pipeline?card=${id(1)}`, { scroll: false })
  })
})

describe('Pipeline — editor', () => {
  it('editar hook falado salva após o debounce com expectedUpdatedAt', async () => {
    db.tables.pipeline_card!.push(card(1, { title: 'Clareamento dói?' }))
    const user = await renderPage(`card=${id(1)}`)
    const editor = await screen.findByRole('dialog', { name: 'Clareamento dói?' })

    const started = Date.now()
    await user.type(within(editor).getByLabelText('Hook falado'), 'Se dói, alguém fez errado')
    expect(callsTo('PATCH', `/v1/pipeline/${id(1)}`)).toHaveLength(0)
    expect(within(editor).getByText('Salvando…')).toBeInTheDocument()

    await waitFor(() => expect(callsTo('PATCH', `/v1/pipeline/${id(1)}`)).toHaveLength(1), { timeout: 3000 })
    expect(Date.now() - started).toBeGreaterThanOrEqual(800)
    const body = bodyOf(callsTo('PATCH', `/v1/pipeline/${id(1)}`)[0]!)
    expect(body.expectedUpdatedAt).toBe(CREATED)
    expect(body.content).toMatchObject({ spoken_hook: 'Se dói, alguém fez errado' })
    expect(await within(editor).findByText('Salvo')).toBeInTheDocument()
  })

  it('409 conflict mostra o aviso de alteração e para de salvar', async () => {
    db.tables.pipeline_card!.push(card(1, { title: 'Clareamento dói?', origin: 'mcp', origin_detail: 'ChatGPT' }))
    const user = await renderPage(`card=${id(1)}`)
    const editor = await screen.findByRole('dialog', { name: 'Clareamento dói?' })

    // O ChatGPT edita o card enquanto o editor está aberto.
    const row = db.tables.pipeline_card![0]!
    row.updated_at = new Date(Date.now() - 60_000).toISOString()
    row.content = { ...(row.content as Row), cta: 'Comenta DOR' }

    await user.type(within(editor).getByLabelText('Hook falado'), 'Primeira versão')
    const alert = await within(editor).findByRole('alert', {}, { timeout: 3000 })
    expect(alert).toHaveTextContent('Este card foi alterado em outro lugar há 1 min')
    expect(alert).not.toHaveTextContent('ChatGPT')
    expect(within(alert).getByRole('button', { name: 'Recarregar' })).toBeInTheDocument()
    expect(callsTo('PATCH', `/v1/pipeline/${id(1)}`)).toHaveLength(1)

    // Continua editando: nada sai até recarregar.
    await user.type(within(editor).getByLabelText('Hook falado'), ' e mais')
    await new Promise((r) => setTimeout(r, 1000))
    expect(callsTo('PATCH', `/v1/pipeline/${id(1)}`)).toHaveLength(1)

    // Recarregar traz a versão do ChatGPT e volta a salvar.
    await user.click(within(alert).getByRole('button', { name: 'Recarregar' }))
    await waitFor(() => expect(within(editor).getByLabelText('CTA')).toHaveValue('Comenta DOR'))
    expect(within(editor).queryByRole('alert')).not.toBeInTheDocument()
    expect(within(editor).getByLabelText('Hook falado')).toHaveValue('')
  })

  it('trocar formato com conteúdo pede confirmação', async () => {
    db.tables.pipeline_card!.push(
      card(1, {
        title: 'Mitos do aparelho',
        content: { spoken_hook: 'Ninguém te conta isso', on_screen_hook: null, beats: ['Abrir'], cta: null, recording_notes: null },
      }),
    )
    const user = await renderPage(`card=${id(1)}`)
    const editor = await screen.findByRole('dialog', { name: 'Mitos do aparelho' })

    await user.click(within(editor).getByRole('radio', { name: 'Carrossel' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Trocar para Carrossel?' })
    expect(callsTo('PATCH', `/v1/pipeline/${id(1)}`)).toHaveLength(0)

    // Cancelar mantém o Reel.
    await user.click(within(confirm).getByRole('button', { name: 'Cancelar' }))
    expect(within(editor).getByLabelText('Hook falado')).toHaveValue('Ninguém te conta isso')

    await user.click(within(editor).getByRole('radio', { name: 'Carrossel' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Trocar formato' }))
    await waitFor(() => expect(callsTo('PATCH', `/v1/pipeline/${id(1)}`)).toHaveLength(1))
    expect(bodyOf(callsTo('PATCH', `/v1/pipeline/${id(1)}`)[0]!)).toMatchObject({
      format: 'carousel',
      expectedUpdatedAt: CREATED,
    })
    expect(within(editor).getByRole('button', { name: 'Adicionar slide' })).toBeInTheDocument()
    expect(within(editor).queryByLabelText('Hook falado')).not.toBeInTheDocument()
  })

  it('carrossel adiciona, remove e reordena slides', async () => {
    db.tables.pipeline_card!.push(
      card(1, {
        title: '5 mitos',
        format: 'carousel',
        content: {
          slides: [
            { title: 'Mito 1', body: 'Dói' },
            { title: 'Mito 2', body: 'É caro' },
          ],
          cta: null,
        },
      }),
    )
    const user = await renderPage(`card=${id(1)}`)
    const editor = await screen.findByRole('dialog', { name: '5 mitos' })
    const slides = () => within(within(editor).getByRole('list', { name: 'Slides' })).getAllByRole('listitem')
    expect(slides()).toHaveLength(2)

    // Adiciona e preenche o terceiro.
    await user.click(within(editor).getByRole('button', { name: 'Adicionar slide' }))
    expect(slides()).toHaveLength(3)
    await user.type(within(slides()[2]!).getByLabelText('Título do slide 3'), 'Mito 3')

    // Remove o primeiro.
    await user.click(within(slides()[0]!).getByRole('button', { name: 'Remover slide 1' }))
    expect(slides()).toHaveLength(2)
    expect(within(slides()[0]!).getByLabelText('Título do slide 1')).toHaveValue('Mito 2')

    // Arrasta o último (Mito 3) para cima do primeiro.
    const [first, second] = slides().map((li) => li.dataset.sortableId!)
    drag('slides', second!, first!)
    expect(within(slides()[0]!).getByLabelText('Título do slide 1')).toHaveValue('Mito 3')

    await waitFor(() => expect(callsTo('PATCH', `/v1/pipeline/${id(1)}`).length).toBeGreaterThan(0), { timeout: 3000 })
    const last = callsTo('PATCH', `/v1/pipeline/${id(1)}`).at(-1)!
    expect((bodyOf(last).content as Row).slides).toEqual([
      { title: 'Mito 3', body: '' },
      { title: 'Mito 2', body: 'É caro' },
    ])
  })

  it('edições durante um PATCH em andamento saem num segundo PATCH com o updated_at novo', async () => {
    db.tables.pipeline_card!.push(card(1, { title: 'Clareamento dói?' }))
    const user = await renderPage(`card=${id(1)}`)
    const editor = await screen.findByRole('dialog', { name: 'Clareamento dói?' })
    let release!: () => void
    ctl.patchGate = new Promise((r) => (release = r))

    await user.type(within(editor).getByLabelText('Hook falado'), 'Primeira')
    await waitFor(() => expect(callsTo('PATCH', `/v1/pipeline/${id(1)}`)).toHaveLength(1), { timeout: 3000 })
    // O primeiro ainda não voltou: esta edição espera por ele.
    await user.type(within(editor).getByLabelText('CTA'), 'Comenta DOR')
    await new Promise((r) => setTimeout(r, 900))
    expect(callsTo('PATCH', `/v1/pipeline/${id(1)}`)).toHaveLength(1)

    ctl.patchGate = null
    release()
    await waitFor(() => expect(callsTo('PATCH', `/v1/pipeline/${id(1)}`)).toHaveLength(2), { timeout: 3000 })
    const [first, second] = callsTo('PATCH', `/v1/pipeline/${id(1)}`).map(bodyOf)
    expect(first!.expectedUpdatedAt).toBe(CREATED)
    // O `updated_at` que o primeiro PATCH devolveu.
    expect(second!.expectedUpdatedAt).toBe(new Date(Date.parse(CREATED) + 1000).toISOString())
    expect(second!.content).toMatchObject({ spoken_hook: 'Primeira', cta: 'Comenta DOR' })
    expect(await within(editor).findByText('Salvo')).toBeInTheDocument()
    expect(within(editor).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('fechar o editor manda as edições pendentes', async () => {
    db.tables.pipeline_card!.push(card(1, { title: 'Clareamento dói?' }))
    const user = await renderPage(`card=${id(1)}`)
    const editor = await screen.findByRole('dialog', { name: 'Clareamento dói?' })

    await user.type(within(editor).getByLabelText('Hook falado'), 'Antes de fechar')
    await user.click(within(editor).getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() => expect(callsTo('PATCH', `/v1/pipeline/${id(1)}`)).toHaveLength(1))
    expect(bodyOf(callsTo('PATCH', `/v1/pipeline/${id(1)}`)[0]!).content).toMatchObject({ spoken_hook: 'Antes de fechar' })
    expect(nav.replace).toHaveBeenLastCalledWith('/pipeline', { scroll: false })
  })

  it('fechar depois de um salvamento que falhou pede para descartar', async () => {
    db.tables.pipeline_card!.push(card(1, { title: 'Clareamento dói?' }))
    ctl.patchFails = true
    const user = await renderPage(`card=${id(1)}`)
    const editor = await screen.findByRole('dialog', { name: 'Clareamento dói?' })

    await user.type(within(editor).getByLabelText('Hook falado'), 'Vai falhar')
    expect(await within(editor).findByText('Não salvo', {}, { timeout: 3000 })).toBeInTheDocument()
    await user.click(within(editor).getByRole('button', { name: 'Fechar' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Descartar alterações não salvas?' })
    await user.click(within(confirm).getByRole('button', { name: 'Continuar editando' }))
    expect(screen.getByRole('dialog', { name: 'Clareamento dói?' })).toBeInTheDocument()

    await user.click(within(editor).getByRole('button', { name: 'Fechar' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Descartar e fechar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 100))
    // Descartado: nada além do PATCH que falhou.
    expect(callsTo('PATCH', `/v1/pipeline/${id(1)}`)).toHaveLength(1)
  })

  it('fechar um card novo logo depois de digitar o título não reabre o editor', async () => {
    const user = await renderPage()
    await user.click(await screen.findByRole('button', { name: 'Novo card' }))
    const editor = await screen.findByRole('dialog', { name: 'Novo card' })
    await user.type(within(editor).getByLabelText('Título'), 'Ideia rápida')
    await user.click(within(editor).getByRole('button', { name: 'Fechar' }))

    // O card é criado (o pendente sai no fechamento), mas o editor não volta.
    await waitFor(() => expect(callsTo('POST', '/v1/pipeline')).toHaveLength(1))
    expect(bodyOf(callsTo('POST', '/v1/pipeline')[0]!)).toMatchObject({ title: 'Ideia rápida', status: 'idea' })
    await new Promise((r) => setTimeout(r, 100))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(nav.replace).toHaveBeenLastCalledWith('/pipeline', { scroll: false })
    expect(nav.replace).not.toHaveBeenCalledWith(`/pipeline?card=${id(99)}`, expect.anything())
    // O quadro recarrega e mostra o card.
    expect(await within(await findColumn('Ideia')).findByText('Ideia rápida')).toBeInTheDocument()
  })
})
