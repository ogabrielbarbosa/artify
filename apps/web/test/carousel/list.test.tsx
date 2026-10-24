import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render as rtlRender, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { CarouselList } from '../../src/components/carousel/CarouselList'
import { ToastProvider } from '../../src/components/ui'
import type { CarouselEditorApi, CarouselListRow } from '../../src/lib/queries/carousel-editor'

const nav = vi.hoisted(() => ({ push: vi.fn(), params: new URLSearchParams() }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/carrosseis',
  useRouter: () => ({ push: nav.push, replace: vi.fn(), refresh: vi.fn() }),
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

const row = (o: Partial<CarouselListRow> = {}): CarouselListRow => ({
  id: 'k-1',
  title: '5 erros no Claude',
  platform: 'instagram',
  format: 'carousel',
  status: 'script',
  slideCount: 8,
  templateName: 'Meu visual',
  render: 'stale',
  thumbPath: null,
  lastMcpAt: null,
  ...o,
})

function fakeApi(rows: CarouselListRow[] = [row()]) {
  return {
    list: vi.fn(async () => rows),
    thumbUrl: vi.fn(async () => null),
    searchSources: vi.fn(async () => [{ id: 'r-1', title: 'Reel do Claude', platform: 'instagram', format: 'reel', status: 'ready' }]),
    createBlank: vi.fn(async () => ({ cardId: 'novo-1' })),
    createFrom: vi.fn(async () => ({ cardId: 'novo-2' })),
  } as unknown as CarouselEditorApi
}

describe('CarouselList', () => {
  it('lista com rede, slides, template e selo das imagens; padrão Roteiro + Pronto', async () => {
    const api = fakeApi()
    render(<CarouselList api={api} />)
    const item = await screen.findByRole('link', { name: /5 erros no Claude/ })
    expect(item).toHaveAttribute('href', '/carrosseis/k-1')
    expect(within(item).getByText('8 slides')).toBeInTheDocument()
    expect(within(item).getByText('Meu visual')).toBeInTheDocument()
    expect(within(item).getByText('Desatualizadas')).toBeInTheDocument()
    expect(api.list).toHaveBeenCalledWith('c-1', { platform: null, statuses: ['script', 'ready'] })
  })

  it('selo "Claude editando agora" com atividade do MCP no último minuto', async () => {
    render(<CarouselList api={fakeApi([row({ lastMcpAt: new Date().toISOString() })])} />)
    expect(await screen.findByText('Claude editando agora')).toBeInTheDocument()
  })

  it('filtro de status refaz a busca', async () => {
    const api = fakeApi()
    render(<CarouselList api={api} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Publicado' }))
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith('c-1', { platform: null, statuses: ['script', 'ready', 'published'] }))
  })

  it('não deixa desmarcar o último status (a busca nunca vai vazia)', async () => {
    const api = fakeApi()
    render(<CarouselList api={api} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Roteiro' }))
    await user.click(screen.getByRole('button', { name: 'Pronto' }))
    expect(screen.getByRole('button', { name: 'Pronto' })).toHaveAttribute('aria-pressed', 'true')
    for (const [, f] of (api.list as ReturnType<typeof vi.fn>).mock.calls) expect((f as { statuses: string[] }).statuses.length).toBeGreaterThan(0)
  })

  it('Novo carrossel cria o card vazio e abre o editor', async () => {
    const api = fakeApi()
    render(<CarouselList api={api} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Novo carrossel' }))
    await user.type(screen.getByLabelText('Título'), 'Meu carrossel')
    await user.click(screen.getByRole('button', { name: 'Criar e abrir' }))
    await waitFor(() => expect(api.createBlank).toHaveBeenCalledWith('c-1', { platform: 'instagram', title: 'Meu carrossel' }))
    expect(nav.push).toHaveBeenCalledWith('/carrosseis/novo-1')
  })

  it('A partir de um conteúdo cria ligado à origem e abre o editor com a caixa do assistente', async () => {
    const api = fakeApi()
    render(<CarouselList api={api} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'A partir de um conteúdo' }))
    await user.click(await screen.findByRole('button', { name: /Reel do Claude/ }))
    await waitFor(() => expect(api.createFrom).toHaveBeenCalledWith('c-1', 'r-1'))
    expect(nav.push).toHaveBeenCalledWith('/carrosseis/novo-2?origem=1')
  })

  it('estado vazio explica e leva à pipeline', async () => {
    render(<CarouselList api={fakeApi([])} />)
    expect(await screen.findByText('Nenhum carrossel por aqui')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ir para a pipeline' })).toHaveAttribute('href', '/pipeline')
  })
})
