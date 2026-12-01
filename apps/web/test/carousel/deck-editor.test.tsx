import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react'
import type { DeckInput, El, SlideWarning } from '@repo/render/layout'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DeckEditor } from '../../src/components/carousel/deck/DeckEditor'
import { ToastProvider } from '../../src/components/ui'
import type { RenderApi } from '../../src/lib/queries/carousel'
import type { DeckApi, DeckCard } from '../../src/lib/queries/carousel-deck'

vi.mock('next/navigation', () => ({
  usePathname: () => '/carrosseis/k-1',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('../../src/lib/supabase-browser', () => ({ getSupabaseBrowser: () => ({}) }))
vi.mock('../../src/lib/workspace', () => ({ useWorkspace: () => ({ companyId: 'c-1', userId: 'u-1' }) }))

// A medida de verdade (fontes, Worker) é testada no deck-view; aqui, uma árvore mínima com os `data-field`.
const layout = vi.hoisted(() => ({ warnings: [] as SlideWarning[] }))
vi.mock('../../src/lib/render/useDeckLayout', () => ({
  useDeckLayout: (input: DeckInput | null) => {
    if (!input) return { els: null, warnings: [], ready: false, error: null }
    // Como o layout de verdade: texto vazio não tem nó, a menos que o editor peça `placeholders`.
    const field = (name: string, text: string): El[] =>
      text || (input.placeholders && name !== 'cta')
        ? [
            {
              type: 'div',
              props: {
                'data-field': name,
                'data-size': 48,
                'data-width': 920,
                ...(text ? {} : { 'data-empty': true }),
                style: { display: 'flex', fontFamily: 'Inter' },
                children: text,
              },
            },
          ]
        : []
    const els: El[] = input.slides.map((s, i) => ({
      type: 'div',
      props: {
        'data-slide': i,
        style: { display: 'flex', width: 1080, height: 1350, background: input.design.background },
        children: [...field('title', s.title), ...field('body', s.body), ...(i === input.slides.length - 1 ? field('cta', input.cta ?? '') : [])],
      },
    }))
    return { els, warnings: layout.warnings, ready: true, error: null }
  },
}))

const render = (ui: ReactElement) =>
  rtlRender(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>,
  )

const baseCard = (o: Partial<DeckCard> = {}): DeckCard => ({
  id: 'k-1',
  title: '5 prompts do Claude Code',
  platform: 'instagram',
  format: 'carousel',
  status: 'script',
  publishStatus: 'none',
  slides: [
    { id: 's_aaaaaaaa', title: 'Capa', body: 'Arrasta', photo_id: null },
    { id: 's_bbbbbbbb', title: 'Peça o plano', body: 'Antes do código', photo_id: null },
    { id: 's_cccccccc', title: 'Rode os testes', body: 'Sempre', photo_id: null },
  ],
  cta: null,
  caption: null,
  override: null,
  ...o,
})

function setup(card = baseCard()) {
  const api = {
    loadCard: vi.fn(async () => card),
    loadBrandDesign: vi.fn(async () => null),
    loadBrand: vi.fn(async () => ({ displayName: 'Gabriel', handle: 'ogabrielbarbosa', avatarPng: null, isVerified: true })),
    loadPhotos: vi.fn(async () => []),
    loadActivity: vi.fn(async () => []),
    subscribeActivity: vi.fn(() => () => {}),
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
  return { api, renderApi }
}

const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

describe('DeckEditor', () => {
  beforeEach(() => {
    layout.warnings = []
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('carrossel do Canva: avisa que edita no app, sem os slides', async () => {
    const s = setup({ ...baseCard(), canvas: true })
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    expect(await screen.findByText('Este carrossel é do Canva')).toBeInTheDocument()
    expect(screen.queryByText('Slide 1 de 3')).not.toBeInTheDocument()
  })

  it('carrega os slides e troca pelo próximo', async () => {
    const s = setup()
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    expect(await screen.findByText('Slide 1 de 3')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Próximo slide' }))
    expect(screen.getByText('Slide 2 de 3')).toBeInTheDocument()
  })

  it('clicar no título e digitar salva o slide uma vez, 600 ms depois', async () => {
    const s = setup()
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    fireEvent.click(screen.getByRole('button', { name: 'Próximo slide' }))
    const stage = screen.getByRole('region', { name: 'Slide atual' })
    fireEvent.click(stage.querySelector('[data-field="title"]')!)
    const box = await screen.findByRole('textbox', { name: 'Título' })
    // Relógio falso só para o debounce (o carregamento usa o real).
    vi.useFakeTimers()
    box.textContent = 'Peça o plano antes'
    fireEvent.input(box)
    box.textContent = 'Peça o plano antes do código'
    fireEvent.input(box)
    await tick(599)
    expect(s.api.saveSlide).not.toHaveBeenCalled()
    await tick(1)
    expect(s.api.saveSlide).toHaveBeenCalledTimes(1)
    expect(s.api.saveSlide).toHaveBeenCalledWith('k-1', 's_bbbbbbbb', { title: 'Peça o plano antes do código' })
  })

  it('preset Grafite no Visual salva as três cores 400 ms depois', async () => {
    const s = setup()
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    fireEvent.click(screen.getAllByRole('button', { name: 'Visual' })[0]!)
    const grafite = await screen.findByRole('button', { name: 'Grafite' })
    vi.useFakeTimers()
    fireEvent.click(grafite)
    await tick(399)
    expect(s.api.saveCardDesign).not.toHaveBeenCalled()
    await tick(1)
    expect(s.api.saveCardDesign).toHaveBeenCalledTimes(1)
    expect(s.api.saveCardDesign).toHaveBeenCalledWith('k-1', { patch: { background: '#1F2328', text: '#F5F5F5', muted: '#A8A8A8' } })
  })

  it('"Usar como padrão da marca" promove o visual do card', async () => {
    const s = setup(baseCard({ override: { background: '#1F2328' } }))
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    fireEvent.click(screen.getAllByRole('button', { name: 'Visual' })[0]!)
    expect(await screen.findByText('Este carrossel tem visual próprio')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Usar como padrão da marca' }))
    await waitFor(() => expect(s.api.saveCardDesign).toHaveBeenCalledWith('k-1', { promote: true }))
  })

  it('aviso de corte mostra quanto encurtar', async () => {
    layout.warnings = [{ slide: 1, code: 'body_truncated', overflow_chars: 30 }]
    const s = setup()
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    expect(await screen.findByText('Texto cortado: encurte ~30 caracteres')).toBeInTheDocument()
    expect(screen.getByText('A fonte já está no mínimo. O que passa da linha não sai na imagem.')).toBeInTheDocument()
  })

  it('card sem slides mostra o pedido para o assistente com copiar', async () => {
    const s = setup(baseCard({ slides: [] }))
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    expect(await screen.findByText(/Abra no Claude ou ChatGPT e peça/)).toBeInTheDocument()
    expect(screen.getByText(/escreve o carrossel do card “5 prompts do Claude Code”/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Copiar/ })).toBeInTheDocument()
  })

  it('publicação agendada: clicar no texto não abre a edição', async () => {
    const s = setup(baseCard({ publishStatus: 'scheduled' }))
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    const stage = screen.getByRole('region', { name: 'Slide atual' })
    fireEvent.click(stage.querySelector('[data-field="title"]')!)
    await act(async () => {})
    expect(screen.queryByRole('textbox', { name: 'Título' })).toBeNull()
  })

  it('não tem botões de estrutura (adicionar, duplicar, remover)', async () => {
    const s = setup()
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    expect(screen.queryByRole('button', { name: 'Ver como vai sair' })).toBeNull()
    expect(screen.getAllByRole('button', { name: /Baixar imagens/ }).length).toBeGreaterThan(0)
    for (const name of [/Adicionar/i, /Duplicar/i, /Remover/i]) expect(screen.queryByRole('button', { name })).toBeNull()
  })

  it('apagar o título inteiro não desmonta o campo em edição', async () => {
    const s = setup()
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    fireEvent.click(screen.getByRole('region', { name: 'Slide atual' }).querySelector('[data-field="title"]')!)
    const box = await screen.findByRole('textbox', { name: 'Título' })
    box.textContent = ''
    fireEvent.input(box)
    await act(async () => {})
    expect(screen.getByRole('textbox', { name: 'Título' })).toBe(box)
  })

  it('texto vazio continua clicável', async () => {
    const s = setup(baseCard({ slides: [{ id: 's_aaaaaaaa', title: 'Capa', body: '', photo_id: null }] }))
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 1')
    const empty = screen.getByRole('region', { name: 'Slide atual' }).querySelector('[data-field="body"]')
    expect(empty).toHaveAttribute('data-empty')
    fireEvent.click(empty!)
    expect(await screen.findByRole('textbox', { name: 'Texto' })).toBeInTheDocument()
  })

  it('"Usar como padrão da marca" não promove se o visual pendente não salvou', async () => {
    const s = setup()
    const failPatch = async (_card: string, body: { patch?: unknown }) => {
      if (body.patch) throw new Error('rede')
      return {}
    }
    s.api.saveCardDesign.mockImplementation(failPatch as never)
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    fireEvent.click(screen.getAllByRole('button', { name: 'Visual' })[0]!)
    fireEvent.click(await screen.findByRole('button', { name: 'Grafite' }))
    fireEvent.click(screen.getByRole('button', { name: 'Usar como padrão da marca' }))
    await waitFor(() => expect(s.api.saveCardDesign).toHaveBeenCalledTimes(1))
    await act(async () => {})
    expect(s.api.saveCardDesign).not.toHaveBeenCalledWith('k-1', { promote: true })
    expect(screen.queryByText('Visual salvo como padrão da marca')).toBeNull()
  })

  it('sair da página sem token manda o visual pendente com keepalive', async () => {
    const s = setup()
    s.api.getToken.mockResolvedValue(null as unknown as string)
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    fireEvent.click(screen.getAllByRole('button', { name: 'Visual' })[0]!)
    fireEvent.click(await screen.findByRole('button', { name: 'Grafite' }))
    fireEvent(window, new Event('pagehide'))
    expect(s.api.saveCardDesign).toHaveBeenCalledWith(
      'k-1',
      { patch: { background: '#1F2328', text: '#F5F5F5', muted: '#A8A8A8' } },
      { keepalive: true },
    )
  })

  it('← → não trocam de slide com uma gaveta aberta', async () => {
    const s = setup()
    render(<DeckEditor cardId="k-1" api={s.api} renderApi={s.renderApi} />)
    await screen.findByText('Slide 1 de 3')
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(screen.getByText('Slide 2 de 3')).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: 'Legenda' })[0]!)
    await screen.findByRole('dialog')
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(screen.getByText('Slide 2 de 3')).toBeInTheDocument()
  })
})
