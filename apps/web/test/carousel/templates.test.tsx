import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render as rtlRender, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { RenderInput } from '@repo/render/hash'
import type { ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { TemplateEditor } from '../../src/components/carousel/TemplateEditor'
import { TemplateList } from '../../src/components/carousel/TemplateList'
import { ToastProvider } from '../../src/components/ui'
import type { CarouselEditorApi, TemplateRow } from '../../src/lib/queries/carousel-editor'
import type { PreviewRenderer } from '../../src/lib/render/preview'

const nav = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/carrosseis/templates',
  useRouter: () => ({ push: nav.push, replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('../../src/lib/supabase-browser', () => ({ getSupabaseBrowser: () => ({}) }))
vi.mock('../../src/lib/workspace', () => ({ useWorkspace: () => ({ companyId: 'c-1', userId: 'u-1' }) }))

const render = (ui: ReactElement) =>
  rtlRender(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>,
  )

const STYLE = { background: 'branco', accent: 'azul', font: 'inter' } as const
const T: TemplateRow[] = [
  { id: '00000000-0000-4000-8000-000000000001', name: 'Clássico', base: 'classico', style: STYLE, options: {}, is_default: false, system: true },
  { id: '00000000-0000-4000-8000-000000000002', name: 'Tweet', base: 'tweet', style: STYLE, options: {}, is_default: false, system: true },
  { id: 't-1', name: 'Meu visual', base: 'classico', style: STYLE, options: {}, is_default: true, system: false },
]

function fakeApi() {
  return {
    loadTemplates: vi.fn(async () => T),
    loadBrand: vi.fn(async () => ({ displayName: 'Gabriel', handle: 'ogabarbosa', avatarPng: null, isVerified: false })),
    countTemplateCards: vi.fn(async () => 3),
    createTemplate: vi.fn(async () => ({ template: { ...T[2]!, id: 't-2', name: 'Tweet (cópia)' } })),
    updateTemplate: vi.fn(async () => ({ template: T[2]! })),
    deleteTemplate: vi.fn(async () => ({ cards: 3 })),
    setDefaultTemplate: vi.fn(async () => {}),
  } as unknown as CarouselEditorApi
}
const renderer: PreviewRenderer = {
  prepare: vi.fn(async () => {}),
  renderSlideSvgsAt: vi.fn(async (input: RenderInput, idx: number[]) => ({
    svgs: Object.fromEntries(idx.map((i) => [i, `<svg>${input.template.style.background}-${i}</svg>`])),
    warnings: [],
  })),
  fitSlides: vi.fn(() => []),
}

describe('TemplateList', () => {
  it('sistema primeiro com Duplicar; o da company com padrão, editar e apagar (avisa quantos cards)', async () => {
    const api = fakeApi()
    render(<TemplateList api={api} />)
    const sys = await screen.findByRole('listitem', { name: 'Tweet' })
    const user = userEvent.setup()
    await user.click(within(sys).getByRole('button', { name: 'Duplicar para editar' }))
    await waitFor(() => expect(api.createTemplate).toHaveBeenCalledWith('c-1', { name: 'Tweet (cópia)', fromTemplateId: T[1]!.id }))
    expect(nav.push).toHaveBeenCalledWith('/carrosseis/templates/t-2')
    const mine = screen.getByRole('listitem', { name: 'Meu visual' })
    expect(within(mine).getByText('Padrão')).toBeInTheDocument()
    expect(within(mine).getByRole('link', { name: 'Editar' })).toHaveAttribute('href', '/carrosseis/templates/t-1')
    await user.click(within(mine).getByRole('button', { name: 'Apagar' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(await within(dialog).findByText('3 carrosséis usam este template e passam para o padrão.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Apagar template' }))
    await waitFor(() => expect(api.deleteTemplate).toHaveBeenCalledWith('c-1', 't-1'))
  })
})

describe('TemplateEditor', () => {
  it('edita visual e opções com prévia de 3 slides e salva', async () => {
    const api = fakeApi()
    render(<TemplateEditor id="t-1" api={api} renderer={renderer} />)
    await screen.findByRole('heading', { name: 'Meu visual' })
    await waitFor(() => expect(screen.getAllByRole('img', { name: /Prévia: / })).toHaveLength(3))
    const user = userEvent.setup()
    await user.click(screen.getByRole('radio', { name: 'Preto' }))
    await user.click(screen.getByRole('switch', { name: 'Contador (3/8)' }))
    await waitFor(() => expect(screen.getAllByRole('img', { name: /Prévia: / })[0]).toHaveAttribute('src', expect.stringContaining('preto')))
    await user.click(screen.getByRole('button', { name: 'Salvar template' }))
    await waitFor(() =>
      expect(api.updateTemplate).toHaveBeenCalledWith('c-1', 't-1', {
        name: 'Meu visual',
        base: 'classico',
        style: { background: 'preto', accent: 'azul', font: 'inter' },
        options: { show_counter: false },
      }),
    )
  })

  it('template do sistema é só leitura', async () => {
    render(<TemplateEditor id={T[0]!.id} api={fakeApi()} renderer={renderer} />)
    expect(await screen.findByText('Template do sistema: duplique para editar.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Salvar template' })).not.toBeInTheDocument()
  })

  it('Usar como padrão', async () => {
    const api = fakeApi()
    const row = { ...T[2]!, is_default: false }
    ;(api.loadTemplates as ReturnType<typeof vi.fn>).mockResolvedValue([T[0], T[1], row])
    render(<TemplateEditor id="t-1" api={api} renderer={renderer} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Usar como padrão' }))
    await waitFor(() => expect(api.setDefaultTemplate).toHaveBeenCalledWith('c-1', 't-1'))
  })
})
