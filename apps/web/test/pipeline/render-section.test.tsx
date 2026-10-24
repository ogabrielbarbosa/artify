import { renderHash } from '@repo/render/hash'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render as rtlRender, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { RenderSection } from '../../src/components/pipeline/RenderSection'
import { ToastProvider } from '../../src/components/ui'
import type { CardRenderState, RenderApi } from '../../src/lib/queries/carousel'

vi.mock('../../src/lib/supabase-browser', () => ({ getSupabaseBrowser: () => ({}) }))

const render = (ui: ReactElement) =>
  rtlRender(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>,
  )

const TEMPLATE = { base: 'classico' as const, style: { background: 'branco' as const, accent: 'azul' as const, font: 'inter' as const }, options: {} }
const SLIDES = [
  { title: 'Capa', body: 'x' },
  { title: 'Meio', body: 'y' },
  { title: 'Fim', body: 'z' },
]
const content = { slides: SLIDES, cta: null }
const hash = renderHash({ template: { base: 'classico', style: { background: 'branco', accent: 'azul', font: 'inter' }, options: {} }, slides: SLIDES, cta: null })

function fakeApi(state: Partial<CardRenderState> = {}) {
  const api: RenderApi = {
    load: vi.fn(async () => ({ render: null, job: null, manualCount: 0, pdfPath: null, ...state })),
    signedUrl: vi.fn(async (p: string, d?: string) => `https://signed/${p}${d ? `?download=${d}` : ''}`),
    start: vi.fn(async () => ({ jobId: 'j-1' })),
  }
  return api
}
const rendered = (o: Record<string, unknown> = {}) => ({
  id: 'r-1',
  template: 'classico' as const,
  template_id: null as string | null,
  style: { background: 'branco', accent: 'azul', font: 'inter' } as Record<string, unknown>,
  content_hash: hash,
  slide_count: 3,
  slide_paths: ['c/k/render-r-1-01.jpg', 'c/k/render-r-1-02.jpg', 'c/k/render-r-1-03.jpg'],
  warnings: [],
  created_at: '2026-10-23T12:00:00Z',
  ...o,
})
const props = { companyId: 'c', cardId: 'k', platform: 'instagram' as const, format: 'carousel' as const, content, publishStatus: 'none', template: TEMPLATE, templateId: 'sys-classico', templateExplicit: false }

describe('RenderSection', () => {
  it('gera no template do card, sem escolher aqui (H)', async () => {
    const api = fakeApi()
    render(<RenderSection {...props} api={api} />)
    expect(screen.queryByRole('radiogroup', { name: 'Template' })).not.toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Gerar imagens' }))
    await waitFor(() => expect(api.start).toHaveBeenCalledWith('c', 'k', { replace: false }))
  })

  it('render legado (E2) com o visual gravado não aparece desatualizado mesmo com outro visual no card (H)', async () => {
    const other = { ...TEMPLATE, style: { ...TEMPLATE.style, accent: 'verde' as const } }
    render(<RenderSection {...props} template={other} api={fakeApi({ render: rendered() })} />)
    expect(await screen.findByRole('button', { name: 'Gerar de novo' })).toBeInTheDocument()
    expect(screen.queryByText('Desatualizadas: o texto mudou depois de gerar')).not.toBeInTheDocument()
  })

  it('render legado: o template do card editado depois do render aparece desatualizado; sem edição, não (H)', async () => {
    const created = '2026-10-25T00:00:00Z'
    const { unmount } = render(<RenderSection {...props} templateCreatedAt={created} templateUpdatedAt={created} api={fakeApi({ render: rendered() })} />)
    expect(await screen.findByRole('button', { name: 'Gerar de novo' })).toBeInTheDocument()
    expect(screen.queryByText('Desatualizadas: o texto mudou depois de gerar')).not.toBeInTheDocument()
    unmount()
    render(<RenderSection {...props} templateCreatedAt={created} templateUpdatedAt="2026-10-26T00:00:00Z" api={fakeApi({ render: rendered() })} />)
    expect(await screen.findByText('Desatualizadas: o texto mudou depois de gerar')).toBeInTheDocument()
  })

  it('render de outro template que o do card aparece desatualizado (H)', async () => {
    render(<RenderSection {...props} api={fakeApi({ render: rendered({ template_id: 'outro' }) })} />)
    expect(await screen.findByText('Desatualizadas: o texto mudou depois de gerar')).toBeInTheDocument()
  })

  it('aviso de corte chama onWarningClick com o slide (H)', async () => {
    const onWarningClick = vi.fn()
    render(<RenderSection {...props} onWarningClick={onWarningClick} api={fakeApi({ render: rendered({ warnings: [{ slide: 2, code: 'body_truncated' }] }) })} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Slide 2' }))
    expect(onWarningClick).toHaveBeenCalledWith(2)
  })

  it('desabilitado sem card salvo, sem slides ou com publicação agendada (explica)', async () => {
    const { rerender } = render(<RenderSection {...props} cardId={null} api={fakeApi()} />)
    expect(screen.getByText('Salve o card para gerar as imagens.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Gerar imagens' })).toBeDisabled()
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <ToastProvider>
          <RenderSection {...props} content={{ slides: [{ title: ' ', body: '' }], cta: null }} api={fakeApi()} />
        </ToastProvider>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Escreva ao menos um slide para gerar as imagens.')).toBeInTheDocument()
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <ToastProvider>
          <RenderSection {...props} publishStatus="scheduled" api={fakeApi()} />
        </ToastProvider>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('A publicação está agendada ou em andamento: cancele para gerar de novo.')).toBeInTheDocument()
  })

  it('com mídia subida à mão confirma e envia replace', async () => {
    const api = fakeApi({ manualCount: 2 })
    render(<RenderSection {...props} api={api} />)
    const user = userEvent.setup()
    await waitFor(() => expect(api.load).toHaveBeenCalled())
    await user.click(await screen.findByRole('button', { name: 'Gerar imagens' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Isto substitui as 2 imagens do card.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Gerar e substituir' }))
    await waitFor(() => expect(api.start).toHaveBeenCalledWith('c', 'k', { replace: true }))
  })

  it('andamento do job', async () => {
    const api = fakeApi({ job: { id: 'j', status: 'running', progress: 3, total: 8, error: null, created_at: '2026-10-23T12:00:00Z' } })
    render(<RenderSection {...props} api={api} />)
    expect(await screen.findByRole('button', { name: 'Gerando 3/8…' })).toBeDisabled()
  })

  it('miniaturas, lightbox, avisos e selo de desatualizadas', async () => {
    const api = fakeApi({ render: rendered({ warnings: [{ slide: 3, code: 'body_truncated' }] }) })
    const { rerender } = render(<RenderSection {...props} api={api} />)
    const user = userEvent.setup()
    expect(await screen.findByRole('button', { name: 'Gerar de novo' })).toBeInTheDocument()
    expect(await screen.findByAltText('Slide 1')).toHaveAttribute('src', 'https://signed/c/k/render-r-1-01.jpg')
    expect(screen.getByText(/texto cortado/)).toBeInTheDocument()
    expect(screen.queryByText('Desatualizadas: o texto mudou depois de gerar')).not.toBeInTheDocument()
    await user.click(screen.getAllByRole('button').find((b) => b.querySelector('img[alt="Slide 2"]'))!)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Slide 2 de 3')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Próximo slide' }))
    expect(within(dialog).getByText('Slide 3 de 3')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Próximo slide' })).toBeDisabled()
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <ToastProvider>
          <RenderSection {...props} content={{ slides: [...SLIDES.slice(0, 2), { title: 'Fim', body: 'mudou' }], cta: null }} api={api} />
        </ToastProvider>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Desatualizadas: o texto mudou depois de gerar')).toBeInTheDocument()
  })

  it('documento: Baixar PDF', async () => {
    const api = fakeApi({ render: rendered(), pdfPath: 'c/k/render-r-1.pdf' })
    render(<RenderSection {...props} platform="linkedin" format="document" api={api} />)
    const link = await screen.findByRole('link', { name: 'Baixar PDF' })
    await waitFor(() => expect(link).toHaveAttribute('href', 'https://signed/c/k/render-r-1.pdf?download=documento.pdf'))
  })
})
