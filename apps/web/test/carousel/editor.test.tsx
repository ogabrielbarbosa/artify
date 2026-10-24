import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render as rtlRender, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { RenderInput } from '@repo/render/hash'
import type { ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { CarouselEditor } from '../../src/components/carousel/CarouselEditor'
import { ToastProvider } from '../../src/components/ui'
import { ApiError } from '../../src/lib/api'
import type { RenderApi } from '../../src/lib/queries/carousel'
import type { ActivityRow, CarouselEditorApi, EditorCard, TemplateRow } from '../../src/lib/queries/carousel-editor'
import type { PreviewRenderer } from '../../src/lib/render/preview'

const nav = vi.hoisted(() => ({ params: new URLSearchParams() }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/carrosseis/k-1',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => nav.params,
}))
vi.mock('../../src/lib/supabase-browser', () => ({ getSupabaseBrowser: () => ({}) }))
vi.mock('../../src/lib/workspace', () => ({ useWorkspace: () => ({ companyId: 'c-1', userId: 'u-1' }) }))

const render = (ui: ReactElement) =>
  rtlRender(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>,
  )

const TEMPLATES: TemplateRow[] = [
  { id: '00000000-0000-4000-8000-000000000001', name: 'Clássico', base: 'classico', style: { background: 'branco', accent: 'azul', font: 'inter' }, options: {}, is_default: false, system: true },
  { id: '00000000-0000-4000-8000-000000000002', name: 'Tweet', base: 'tweet', style: { background: 'branco', accent: 'azul', font: 'inter' }, options: {}, is_default: false, system: true },
]
const baseCard = (o: Partial<EditorCard> = {}): EditorCard => ({
  id: 'k-1',
  title: '5 erros no Claude',
  platform: 'instagram',
  format: 'carousel',
  status: 'script',
  publishStatus: 'none',
  templateId: null,
  slides: [
    { id: 's_aaaaaaaa', title: 'Capa', body: 'x' },
    { id: 's_bbbbbbbb', title: 'Meio', body: 'y' },
  ],
  cta: null,
  caption: null,
  missingIds: false,
  ...o,
})

function setup(card = baseCard()) {
  let current = card
  let push: ((row: ActivityRow) => void) | null = null
  const api = {
    loadCard: vi.fn(async () => current),
    loadTemplates: vi.fn(async () => TEMPLATES),
    loadActivity: vi.fn(async () => []),
    subscribeActivity: vi.fn((_c: string, _k: string, cb: (row: ActivityRow) => void) => {
      push = cb
      return () => {}
    }),
    loadBrand: vi.fn(async () => ({ displayName: 'Gabriel', handle: 'ogabarbosa', avatarPng: null, isVerified: false })),
    patchSlide: vi.fn(async () => ({ slide: { id: 's_aaaaaaaa', position: 1, title: '', body: '' }, total: 2, fit: [] })),
    addSlide: vi.fn(async () => ({ slide: { id: 's_cccccccc', position: 3, title: '', body: '' }, total: 3, fit: [] })),
    removeSlide: vi.fn(async () => ({ total: 1 })),
    patchCarousel: vi.fn(async () => ({})),
    createTemplate: vi.fn(),
    getToken: vi.fn(async () => 'tok'),
    sendNow: vi.fn(),
  } as unknown as CarouselEditorApi
  const renderer: PreviewRenderer = {
    prepare: vi.fn(async () => {}),
    renderSlideSvgsAt: vi.fn(async (input: RenderInput, indices: number[]) => ({
      svgs: Object.fromEntries(indices.map((i) => [i, `<svg>${input.slides[i]!.title}</svg>`])),
      warnings: [],
    })),
    fitSlides: vi.fn(() => []),
  }
  const renderApi: RenderApi = {
    load: vi.fn(async () => ({ render: null, job: null, manualCount: 0, pdfPath: null })),
    signedUrl: vi.fn(async () => null),
    start: vi.fn(async () => ({ jobId: 'j' })),
  }
  const emit = (row: Partial<ActivityRow>) =>
    act(() =>
      push!({ id: Math.random(), action: 'slide_set', slide_id: null, fields: [], origin: 'mcp', origin_detail: 'Claude', created_at: new Date().toISOString(), created_by: 'u-1', ...row }),
    )
  const setCard = (c: EditorCard) => {
    current = c
  }
  return { api, renderer, renderApi, emit, setCard }
}

const strip = () => within(screen.getByRole('list', { name: 'Slides' })).getAllByRole('listitem')

describe('CarouselEditor', () => {
  it('mostra os slides com a prévia e salva só o slide editado, uma vez, depois de parar de digitar', async () => {
    const s = setup()
    render(<CarouselEditor id="k-1" api={s.api} renderer={s.renderer} renderApi={s.renderApi} />)
    expect(await screen.findByRole('heading', { name: '5 erros no Claude' })).toBeInTheDocument()
    expect(strip()).toHaveLength(2)
    await waitFor(() => expect(screen.getByRole('img', { name: 'Prévia do slide 1' })).toHaveAttribute('src', expect.stringContaining(encodeURIComponent('<svg>Capa</svg>'))))
    const user = userEvent.setup()
    const title = screen.getByLabelText('Título do slide 1')
    await user.clear(title)
    await user.type(title, 'Nova capa')
    await waitFor(() => expect(s.api.patchSlide).toHaveBeenCalled(), { timeout: 2000 })
    expect(s.api.patchSlide).toHaveBeenCalledTimes(1)
    expect(s.api.patchSlide).toHaveBeenCalledWith('c-1', 'k-1', 's_aaaaaaaa', { title: 'Nova capa' })
  })

  it('reordena, adiciona e tira slide', async () => {
    const s = setup()
    render(<CarouselEditor id="k-1" api={s.api} renderer={s.renderer} renderApi={s.renderApi} />)
    await screen.findByRole('list', { name: 'Slides' })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Mover slide 2 para cima' }))
    expect(s.api.patchCarousel).toHaveBeenCalledWith('c-1', 'k-1', { order: ['s_bbbbbbbb', 's_aaaaaaaa'] })
    await user.click(screen.getByRole('button', { name: 'Adicionar slide' }))
    expect(s.api.addSlide).toHaveBeenCalledWith('c-1', 'k-1', {})
    await user.click(screen.getByRole('button', { name: 'Tirar slide 1' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Tirar slide' }))
    expect(s.api.removeSlide).toHaveBeenCalledWith('c-1', 'k-1', 's_aaaaaaaa')
  })

  it('o Claude escrevendo: relê o card, destaca o slide e conta no feed', async () => {
    const s = setup()
    render(<CarouselEditor id="k-1" api={s.api} renderer={s.renderer} renderApi={s.renderApi} />)
    await screen.findByRole('list', { name: 'Slides' })
    s.setCard(baseCard({ slides: [baseCard().slides[0]!, { id: 's_bbbbbbbb', title: 'Meio do Claude', body: 'y' }] }))
    s.emit({ action: 'slide_set', slide_id: 's_bbbbbbbb', fields: ['title'] })
    await waitFor(() => expect(strip()[1]).toHaveTextContent('Meio do Claude'))
    expect(strip()[1]).toHaveAttribute('data-touched', 'true')
    expect(screen.getByText('Claude editando agora')).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Atividade' }))
    expect(await screen.findByText('Claude · mudou o título do slide 2')).toBeInTheDocument()
  })

  it('mudança do Claude no slide que a pessoa está editando não apaga o rascunho', async () => {
    const s = setup()
    render(<CarouselEditor id="k-1" api={s.api} renderer={s.renderer} renderApi={s.renderApi} />)
    await screen.findByRole('list', { name: 'Slides' })
    const user = userEvent.setup()
    const body = screen.getByLabelText('Texto do slide 1')
    await user.type(body, ' meu')
    s.setCard(baseCard({ slides: [{ id: 's_aaaaaaaa', title: 'Capa', body: 'do Claude' }, baseCard().slides[1]!] }))
    s.emit({ action: 'slide_set', slide_id: 's_aaaaaaaa', fields: ['body'] })
    expect(await screen.findByText('Claude também mudou este slide')).toBeInTheDocument()
    expect(screen.getByLabelText('Texto do slide 1')).toHaveValue('x meu')
  })

  it('aba Imagens mostra o gerar imagens; ?origem=1 mostra a frase para o assistente', async () => {
    nav.params = new URLSearchParams('origem=1')
    const s = setup(baseCard({ slides: [] }))
    render(<CarouselEditor id="k-1" api={s.api} renderer={s.renderer} renderApi={s.renderApi} />)
    expect(await screen.findByText(/No autor.ai, escreva o carrossel do card «5 erros no Claude»/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Conectar o assistente' })).toHaveAttribute('href', '/conexoes/assistente')
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'Imagens' }))
    expect(await screen.findByRole('button', { name: 'Gerar imagens' })).toBeInTheDocument()
    nav.params = new URLSearchParams()
  })

  it('CTA e legenda salvam cada um no seu tempo, sem um apagar o outro; depois o valor vem do servidor', async () => {
    const s = setup()
    render(<CarouselEditor id="k-1" api={s.api} renderer={s.renderer} renderApi={s.renderApi} />)
    await screen.findByRole('list', { name: 'Slides' })
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'Carrossel' }))
    await user.type(screen.getByLabelText('CTA'), 'Comenta')
    await user.type(screen.getByLabelText('Legenda'), 'Leg')
    await waitFor(() => expect(s.api.patchCarousel).toHaveBeenCalledWith('c-1', 'k-1', { caption: 'Leg' }), { timeout: 2000 })
    expect(s.api.patchCarousel).toHaveBeenCalledWith('c-1', 'k-1', { cta: 'Comenta' })
    // O Claude grava outro CTA: o campo mostra o do servidor (o rascunho local saiu depois de salvar).
    s.setCard(baseCard({ cta: 'Comenta CLAUDE', caption: 'Leg' }))
    s.emit({ action: 'meta_set', fields: ['cta'] })
    await waitFor(() => expect(screen.getByLabelText('CTA')).toHaveValue('Comenta CLAUDE'))
  })

  it('sair da página antes dos 600 ms manda o rascunho na hora (desmontar e pagehide)', async () => {
    const s = setup()
    const { unmount } = render(<CarouselEditor id="k-1" api={s.api} renderer={s.renderer} renderApi={s.renderApi} />)
    await screen.findByRole('list', { name: 'Slides' })
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Texto do slide 1'), '!')
    // Sem await no caminho: o envio sai no mesmo tique do pagehide, com o token já guardado.
    window.dispatchEvent(new Event('pagehide'))
    expect(s.api.sendNow).toHaveBeenCalledWith('c-1', '/v1/pipeline/k-1/slides/s_aaaaaaaa', 'PATCH', { body: 'x!' }, 'tok')
    expect(s.api.patchSlide).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText('Título do slide 1'), '?')
    unmount()
    expect(s.api.sendNow).toHaveBeenLastCalledWith('c-1', '/v1/pipeline/k-1/slides/s_aaaaaaaa', 'PATCH', { body: 'x!', title: 'Capa?' }, 'tok')
  })

  it('slide que sumiu (404, os ids mudaram): recarrega o card e avisa', async () => {
    const s = setup()
    ;(s.api.patchSlide as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new ApiError(404, 'not_found', 'slide_id'))
    render(<CarouselEditor id="k-1" api={s.api} renderer={s.renderer} renderApi={s.renderApi} />)
    await screen.findByRole('list', { name: 'Slides' })
    const loads = (s.api.loadCard as ReturnType<typeof vi.fn>).mock.calls.length
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Texto do slide 1'), '!')
    expect(await screen.findByText('Os slides mudaram enquanto você editava', {}, { timeout: 2000 })).toBeInTheDocument()
    expect((s.api.loadCard as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(loads)
    expect(screen.getByLabelText('Texto do slide 1')).toHaveValue('x')
  })

  it('card com publicação agendada fica só leitura', async () => {
    const s = setup(baseCard({ publishStatus: 'scheduled' }))
    render(<CarouselEditor id="k-1" api={s.api} renderer={s.renderer} renderApi={s.renderApi} />)
    expect(await screen.findByText('A publicação está agendada: cancele na pipeline para editar os slides.')).toBeInTheDocument()
    expect(screen.getByLabelText('Título do slide 1')).toBeDisabled()
  })
})
