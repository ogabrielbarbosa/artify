import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render as rtlRender, screen } from '@testing-library/react'
import type { DeckInput, El } from '@repo/render/layout'
import type { ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DeckEditor } from '../../src/components/carousel/deck/DeckEditor'
import { diffFields } from '../../src/components/carousel/deck/useTypewriter'
import { ToastProvider } from '../../src/components/ui'
import { activitySentence } from '../../src/lib/carousel-activity'
import type { RenderApi } from '../../src/lib/queries/carousel'
import type { DeckApi, DeckCard } from '../../src/lib/queries/carousel-deck'
import type { ActivityRow } from '../../src/lib/queries/carousel-deck'

vi.mock('next/navigation', () => ({
  usePathname: () => '/carrosseis/k-1',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('../../src/lib/supabase-browser', () => ({ getSupabaseBrowser: () => ({}) }))
vi.mock('../../src/lib/workspace', () => ({ useWorkspace: () => ({ companyId: 'c-1', userId: 'u-1' }) }))

// Árvore mínima com os `data-field` (a medida de verdade é testada no deck-view).
vi.mock('../../src/lib/render/useDeckLayout', () => ({
  useDeckLayout: (input: DeckInput | null) => {
    if (!input) return { els: null, warnings: [], ready: false, error: null }
    const field = (name: string, text: string): El[] =>
      text || (input.placeholders && name !== 'cta')
        ? [{ type: 'div', props: { 'data-field': name, 'data-size': 48, 'data-width': 920, ...(text ? {} : { 'data-empty': true }), style: { display: 'flex' }, children: text } }]
        : []
    const els: El[] = input.slides.map((s, i) => ({
      type: 'div',
      props: {
        'data-slide': i,
        style: { display: 'flex', width: 1080, height: 1350 },
        children: [...field('title', s.title), ...field('body', s.body), ...(i === input.slides.length - 1 ? field('cta', input.cta ?? '') : [])],
      },
    }))
    return { els, warnings: [], ready: true, error: null }
  },
}))

const render = (ui: ReactElement) =>
  rtlRender(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>,
  )

const SLIDES = [
  { id: 's_aaaaaaaa', title: 'Capa', body: 'Arrasta', photo_id: null },
  { id: 's_bbbbbbbb', title: 'Peça o plano', body: 'Antes do código', photo_id: null },
  { id: 's_cccccccc', title: 'Rode os testes', body: 'Sempre', photo_id: null },
]
const baseCard = (o: Partial<DeckCard> = {}): DeckCard => ({
  id: 'k-1',
  title: '5 prompts do Claude Code',
  platform: 'instagram',
  format: 'carousel',
  status: 'script',
  publishStatus: 'none',
  slides: SLIDES,
  cta: null,
  caption: null,
  override: null,
  ...o,
})
const withSlide = (c: DeckCard, id: string, patch: Partial<DeckCard['slides'][number]>): DeckCard => ({
  ...c,
  slides: c.slides.map((s) => (s.id === id ? { ...s, ...patch } : s)),
})

let rowId = 0
const row = (o: Partial<ActivityRow>): ActivityRow => ({
  id: ++rowId,
  action: 'slide_set',
  slide_id: null,
  fields: [],
  origin: 'mcp',
  origin_detail: 'Claude',
  created_by: 'u-1',
  created_at: new Date().toISOString(),
  ...o,
})

function setup(initial = baseCard(), activity: ActivityRow[] = []) {
  const state: { card: DeckCard; emit: (r: ActivityRow) => void } = { card: initial, emit: () => {} }
  const api = {
    loadCard: vi.fn(async () => state.card),
    loadBrandDesign: vi.fn(async () => null),
    loadBrand: vi.fn(async () => ({ displayName: 'Gabriel', handle: 'ogabrielbarbosa', avatarPng: null, isVerified: true })),
    loadPhotos: vi.fn(async () => []),
    loadActivity: vi.fn(async () => activity),
    subscribeActivity: vi.fn((_c: string, _k: string, cb: (r: ActivityRow) => void) => {
      state.emit = cb
      return () => {}
    }),
    saveSlide: vi.fn(async () => ({ slide: { id: 's', position: 1, title: '', body: '' }, total: 3, warnings: [] })),
    saveMeta: vi.fn(async () => ({})),
    saveCardDesign: vi.fn(async () => ({})),
    saveBrandDesign: vi.fn(async () => ({})),
    uploadPhoto: vi.fn(async () => ({ id: 'p-1' })),
    deletePhoto: vi.fn(async () => {}),
    getToken: vi.fn(async () => 'tok'),
    sendNow: vi.fn(),
  } satisfies DeckApi
  const renderApi: RenderApi = {
    load: vi.fn(async () => ({ render: null, job: null, manualCount: 0, pdfPath: null })),
    signedUrl: vi.fn(async () => null),
    start: vi.fn(async () => ({ jobId: 'j' })),
  }
  /** O Claude grava (o card do fake muda) e a linha chega pelo Realtime. */
  const claude = async (next: DeckCard, r: ActivityRow) => {
    state.card = next
    act(() => state.emit(r))
    // Relê o card (React Query e os microtasks do fake) sem andar o relógio.
    for (let i = 0; i < 5; i++) await act(() => vi.advanceTimersByTimeAsync(0))
  }
  return { api, renderApi, state, claude }
}

const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const stageField = (f: string) => screen.getByRole('region', { name: 'Slide atual' }).querySelector<HTMLElement>(`[data-field="${f}"]`)
/** Texto do campo sem a etiqueta "Claude escrevendo…". */
const fieldText = (f: string) => {
  const c = stageField(f)!.cloneNode(true) as HTMLElement
  c.querySelector('[data-claude-label]')?.remove()
  return c.textContent ?? ''
}

const LONG = 'Peça o plano antes de escrever qualquer linha de código e revise com calma cada passo que ele propõe'

describe('diffFields', () => {
  it('acha só os campos mudados', () => {
    const prev = baseCard({ cta: 'Salva' })
    const next = withSlide(withSlide(prev, 's_bbbbbbbb', { title: 'Novo título' }), 's_cccccccc', { photo_id: 'p-1' })
    expect(diffFields(prev, { ...next, cta: 'Salva e manda' })).toEqual([
      { slideId: 's_bbbbbbbb', field: 'title', from: 'Peça o plano', to: 'Novo título' },
      { slideId: 's_cccccccc', field: 'cta', from: 'Salva', to: 'Salva e manda' },
    ])
  })

  it('slide novo entra com o texto saindo do vazio', () => {
    const prev = baseCard()
    const next = { ...prev, slides: [...prev.slides, { id: 's_dddddddd', title: 'Bônus', body: '', photo_id: null }] }
    expect(diffFields(prev, next)).toEqual([{ slideId: 's_dddddddd', field: 'title', from: '', to: 'Bônus' }])
  })
})

describe('activitySentence', () => {
  const num = (id: string) => ({ s_6: 6, s_2: 2, s_7: 7 })[id] ?? null
  it('frases da spec', () => {
    expect(activitySentence(row({ action: 'slide_set', slide_id: 's_6', fields: ['title'] }), num, 'u-1')).toBe('Claude mudou o título do slide 6')
    expect(activitySentence(row({ action: 'outline_set' }), num, 'u-1', 8)).toBe('Claude criou o plano com 8 slides')
    expect(activitySentence(row({ action: 'design_set', origin: 'web', fields: ['background'] }), num, 'u-1')).toBe('Você mudou o visual')
    expect(activitySentence(row({ action: 'slide_added', slide_id: 's_7' }), num, 'u-1')).toBe('Claude adicionou o slide 7')
    expect(activitySentence(row({ action: 'slide_removed', slide_id: 's_x' }), num, 'u-1')).toBe('Claude tirou um slide')
    expect(activitySentence(row({ action: 'slide_moved' }), num, 'u-1')).toBe('Claude reordenou os slides')
    expect(activitySentence(row({ action: 'photo_set', slide_id: 's_2', fields: ['photo_id'] }), num, 'u-1')).toBe('Claude mudou a foto do slide 2')
  })

  it('slide que não existe mais: sem número', () => {
    expect(activitySentence(row({ action: 'slide_set', slide_id: 's_x', fields: ['title', 'body'] }), num, 'u-1')).toBe('Claude mudou o título e o texto de um slide')
    expect(activitySentence(row({ action: 'slide_set', slide_id: 's_2', fields: ['body'], origin: 'web' }), num, 'u-1')).toBe('Você mudou o texto do slide 2')
  })
})

describe('Claude ao vivo no editor', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('design_set remoto relê o visual da marca', async () => {
    const s = setup()
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    vi.useFakeTimers()
    const before = s.api.loadBrandDesign.mock.calls.length
    await s.claude(baseCard(), row({ action: 'design_set', fields: ['accent'] }))
    expect(s.api.loadBrandDesign.mock.calls.length).toBeGreaterThan(before)
  })

  it('pula para o slide do Claude e o texto cresce do prefixo comum até o fim em 1,5 s', async () => {
    const s = setup()
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    vi.useFakeTimers()
    await s.claude(withSlide(baseCard(), 's_bbbbbbbb', { title: LONG }), row({ slide_id: 's_bbbbbbbb', fields: ['title'] }))
    expect(screen.getByText('Slide 2 de 3')).toBeInTheDocument()
    expect(screen.getByText('Seguindo o Claude')).toBeInTheDocument()
    expect(fieldText('title')).toBe('Peça o plano')
    expect(stageField('title')!.querySelector('[data-claude-cursor]')).not.toBeNull()
    expect(screen.getByText('Claude escrevendo…')).toBeInTheDocument()
    await tick(750)
    const half = fieldText('title')
    expect(half.length).toBeGreaterThan('Peça o plano'.length)
    expect(half.length).toBeLessThan(LONG.length)
    await tick(750)
    expect(fieldText('title')).toBe(LONG)
    expect(screen.queryByText('Claude escrevendo…')).toBeNull()
    // A animação é só de tela: nada foi salvo.
    expect(s.api.saveSlide).not.toHaveBeenCalled()
  })

  it('depois de mexer, não segue; volta a seguir com atividade depois de 10 s parado', async () => {
    const s = setup()
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name: 'Próximo slide' }))
    expect(screen.getByText('Slide 2 de 3')).toBeInTheDocument()
    let c = withSlide(baseCard(), 's_cccccccc', { body: 'Sempre, antes do commit' })
    await s.claude(c, row({ slide_id: 's_cccccccc', fields: ['body'] }))
    expect(screen.getByText('Slide 2 de 3')).toBeInTheDocument()
    expect(screen.queryByText('Seguindo o Claude')).toBeNull()
    await tick(10_000)
    c = withSlide(c, 's_cccccccc', { title: 'Rode os testes já' })
    await s.claude(c, row({ slide_id: 's_cccccccc', fields: ['title'] }))
    expect(screen.getByText('Slide 3 de 3')).toBeInTheDocument()
  })

  it('campo em edição: o texto local fica, o toast avisa e "Usar o do Claude" troca', async () => {
    const s = setup()
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    fireEvent.click(screen.getByRole('button', { name: 'Próximo slide' }))
    fireEvent.click(stageField('title')!)
    const box = await screen.findByRole('textbox', { name: 'Título' })
    vi.useFakeTimers()
    box.textContent = 'Meu título'
    fireEvent.input(box)
    await s.claude(withSlide(baseCard(), 's_bbbbbbbb', { title: 'Título do Claude' }), row({ slide_id: 's_bbbbbbbb', fields: ['title'] }))
    expect(screen.getByRole('textbox', { name: 'Título' })).toHaveTextContent('Meu título')
    expect(screen.getByText('O Claude mudou este texto')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ver' }))
    expect(screen.getByText('Título do Claude')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Usar o do Claude' }))
    await tick(0)
    expect(screen.getByRole('textbox', { name: 'Título' })).toHaveTextContent('Título do Claude')
    expect(screen.queryByText('O Claude mudou este texto')).toBeNull()
    // O salvamento pendente do texto local foi cancelado.
    await tick(1000)
    expect(s.api.saveSlide).not.toHaveBeenCalled()
  })

  it('continuou digitando durante o salvar e o Claude mexe em outro slide: sem toast, sem animar o próprio texto', async () => {
    const s = setup()
    let release = () => {}
    s.api.saveSlide.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ slide: { id: 's', position: 1, title: '', body: '' }, total: 3, warnings: [] })
        }),
    )
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    fireEvent.click(screen.getByRole('button', { name: 'Próximo slide' }))
    fireEvent.click(stageField('title')!)
    const box = await screen.findByRole('textbox', { name: 'Título' })
    vi.useFakeTimers()
    box.textContent = 'Peça o plano A'
    fireEvent.input(box)
    await tick(600)
    expect(s.api.saveSlide).toHaveBeenCalledWith('k-1', 's_bbbbbbbb', { title: 'Peça o plano A' })
    // Segue digitando com o PATCH no ar.
    box.textContent = 'Peça o plano AB'
    fireEvent.input(box)
    // O banco tem o "A" salvo e o Claude muda o slide 3.
    const c = withSlide(withSlide(baseCard(), 's_bbbbbbbb', { title: 'Peça o plano A' }), 's_cccccccc', { body: 'Sempre, antes do commit' })
    await s.claude(c, row({ slide_id: 's_cccccccc', fields: ['body'] }))
    await act(async () => release())
    await tick(0)
    expect(screen.queryByText('O Claude mudou este texto')).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Título' })).toHaveTextContent('Peça o plano AB')
    expect(screen.getByRole('region', { name: 'Slide atual' }).querySelector('[data-claude-writing]')).toBeNull()
  })

  it('campo aberto não conta como parado: o Claude não tira a pessoa do campo', async () => {
    const s = setup()
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    fireEvent.click(screen.getByRole('button', { name: 'Próximo slide' }))
    fireEvent.click(stageField('title')!)
    await screen.findByRole('textbox', { name: 'Título' })
    vi.useFakeTimers()
    await tick(15_000)
    await s.claude(withSlide(baseCard(), 's_cccccccc', { body: 'Sempre, antes do commit' }), row({ slide_id: 's_cccccccc', fields: ['body'] }))
    expect(screen.getByText('Slide 2 de 3')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Título' })).toBeInTheDocument()
  })

  it('slide criado pelo Claude ganha o selo "novo" por 5 s', async () => {
    const s = setup()
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    vi.useFakeTimers()
    const c = baseCard({ slides: [...SLIDES, { id: 's_dddddddd', title: 'Bônus', body: 'Guarde', photo_id: null }] })
    await s.claude(c, row({ action: 'slide_added', slide_id: 's_dddddddd' }))
    expect(screen.getByText('Slide 4 de 4')).toBeInTheDocument()
    expect(screen.getByText('novo')).toBeInTheDocument()
    await tick(5000)
    expect(screen.queryByText('novo')).toBeNull()
  })

  it('body vazio depois do plano do Claude: esqueleto "Claude criando o slide 2"', async () => {
    const card = withSlide(baseCard(), 's_bbbbbbbb', { body: '' })
    const s = setup(card, [row({ action: 'outline_set' })])
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    expect(await screen.findByText('Claude criando o slide 2')).toBeInTheDocument()
    expect(screen.getByText('2 · criando')).toBeInTheDocument()
  })

  it('sem plano do Claude, o body vazio é só o campo vazio', async () => {
    const s = setup(withSlide(baseCard(), 's_bbbbbbbb', { body: '' }))
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    expect(screen.queryByText(/Claude criando/)).toBeNull()
  })

  it('a gaveta Atividade fala em frases e marca "ao vivo"', async () => {
    const s = setup(baseCard(), [row({ slide_id: 's_bbbbbbbb', fields: ['title'] })])
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    fireEvent.click(screen.getByRole('button', { name: 'Atividade' }))
    expect(await screen.findByText('Claude mudou o título do slide 2')).toBeInTheDocument()
    expect(screen.getByText('ao vivo')).toBeInTheDocument()
    expect(screen.getByText(/Você conversa no Claude e as mudanças chegam aqui em menos de 2 s/)).toBeInTheDocument()
  })
})
