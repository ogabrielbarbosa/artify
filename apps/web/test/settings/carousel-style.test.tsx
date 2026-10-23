import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
const db = vi.hoisted(() => ({ style: null as Row | null }))

vi.mock('../../src/lib/supabase-browser', () => {
  function builder() {
    const b = {
      select: () => b,
      eq: () => b,
      maybeSingle: async () => ({ data: db.style, error: null }),
    }
    return b
  }
  return {
    getSupabaseBrowser: () => ({
      auth: {
        getSession: async () => ({ data: { session: { access_token: 'tok' } }, error: null }),
        refreshSession: async () => ({ data: { session: null }, error: new Error('no') }),
      },
      from: builder,
    }),
  }
})
vi.mock('../../src/lib/workspace', () => ({ useWorkspace: () => ({ companyId: 'c-1', userId: 'u-1' }) }))

import { CarouselStyleForm } from '../../src/components/settings/CarouselStyleForm'
import { ToastProvider } from '../../src/components/ui'

const fetchMock = vi.fn<typeof fetch>()
const previews = () => fetchMock.mock.calls.filter(([u]) => String(u).includes('/v1/carousel-style/preview'))
const patches = () => fetchMock.mock.calls.filter(([u, i]) => String(u).endsWith('/v1/carousel-style') && i?.method === 'PATCH')

function renderForm() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <CarouselStyleForm />
      </ToastProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  process.env.NEXT_PUBLIC_API_URL = 'http://api.test'
  db.style = null
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:preview', revokeObjectURL: () => {} }))
  fetchMock.mockImplementation(async (input, init) => {
    if (String(input).includes('/preview')) return new Response(new Uint8Array([0xff, 0xd8, 0xff]), { headers: { 'content-type': 'image/jpeg' } })
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    return new Response(JSON.stringify({ style: { default_template: 'classico', background: 'branco', accent: 'azul', font: 'inter', ...body } }), {
      headers: { 'content-type': 'application/json' },
    })
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Visual do carrossel', () => {
  it('mostra as listas fechadas e os padrões sem linha no banco', async () => {
    renderForm()
    const bg = await screen.findByRole('radiogroup', { name: 'Fundo' })
    expect(within(bg).getAllByRole('radio')).toHaveLength(4)
    expect(within(screen.getByRole('radiogroup', { name: 'Destaque' })).getAllByRole('radio')).toHaveLength(8)
    const fonts = within(screen.getByRole('radiogroup', { name: 'Fonte' })).getAllByRole('radio')
    expect(fonts).toHaveLength(3)
    expect(fonts[2]!.getAttribute('style')).toContain('Lora')
    expect(within(bg).getByRole('radio', { name: 'Branco' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: 'Clássico' })).toHaveAttribute('aria-checked', 'true')
  })

  it('prévia com debounce de 400 ms e os parâmetros; salvar manda o patch', async () => {
    db.style = { default_template: 'tweet', background: 'creme', accent: 'roxo', font: 'lora' }
    renderForm()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await screen.findByRole('radio', { name: 'Grafite' })
    await act(async () => void vi.advanceTimersByTime(450))
    await waitFor(() => expect(previews()).toHaveLength(1))
    await user.click(screen.getByRole('radio', { name: 'Grafite' }))
    await user.click(screen.getByRole('radio', { name: 'Verde' }))
    await act(async () => void vi.advanceTimersByTime(450))
    await waitFor(() => expect(previews()).toHaveLength(2))
    // Debounce: as duas escolhas seguidas viram uma prévia só (sem a intermediária grafite+azul).
    expect(previews().some(([u]) => String(u).includes('background=grafite&accent=azul'))).toBe(false)
    const url = new URL(String(previews()[1]![0]))
    expect(Object.fromEntries(url.searchParams)).toEqual({ template: 'tweet', background: 'grafite', accent: 'verde', font: 'lora' })
    await user.click(screen.getByRole('button', { name: 'Salvar visual' }))
    await waitFor(() => expect(patches()).toHaveLength(1))
    expect(JSON.parse(String(patches()[0]![1]!.body))).toEqual({ default_template: 'tweet', background: 'grafite', accent: 'verde', font: 'lora' })
  })
})
