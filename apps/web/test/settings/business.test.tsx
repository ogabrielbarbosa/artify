import { EMPTY_BUSINESS_PROFILE } from '@repo/core/business-profile'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  eq: vi.fn(),
}))
vi.mock('../../src/lib/supabase-browser', () => ({
  getSupabaseBrowser: () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'tok' } }, error: null }),
      refreshSession: async () => ({ data: { session: null }, error: new Error('no') }),
    },
    from: (table: string) => ({
      select: () => ({
        eq: (col: string, val: string) => {
          db.eq(table, col, val)
          return { maybeSingle: async () => ({ data: db.row, error: null }) }
        },
      }),
    }),
  }),
}))
vi.mock('../../src/lib/workspace', () => ({
  useWorkspace: () => ({
    userId: 'u-1',
    email: 'gabriel@clinicasorriso.com.br',
    name: 'Gabriel Barbosa',
    isPlatformAdmin: false,
    companyId: 'c-1',
    companyName: 'Clínica Sorriso',
    niche: 'Marketing para dentistas',
    actingAsAdmin: false,
    ownAccount: null,
  }),
}))

import { requiredErrors } from '../../src/components/business/BusinessSections'
import { BusinessForm } from '../../src/components/settings/BusinessForm'
import { ToastProvider } from '../../src/components/ui'

const fetchMock = vi.fn<typeof fetch>()
const ok = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

function renderForm() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidate = vi.spyOn(qc, 'invalidateQueries')
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <BusinessForm />
      </ToastProvider>
    </QueryClientProvider>,
  )
  return { invalidate }
}

const patchBody = () => {
  const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/v1/business-profile'))
  return call ? (JSON.parse(String(call[1]?.body)) as Record<string, unknown>) : undefined
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = 'http://api.test'
  db.row = null
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockImplementation(async (input, init) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
    if (String(input).endsWith('/v1/business-profile'))
      return ok({ business_profile: { ...EMPTY_BUSINESS_PROFILE, niche: 'Marketing para dentistas', ...body } })
    return new Response(null, { status: 404 })
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Meu negócio', () => {
  it('loads empty profile and saves only changed keys', async () => {
    const user = userEvent.setup()
    const { invalidate } = renderForm()
    const whatYouDo = await screen.findByLabelText('O que você faz')
    expect(db.eq).toHaveBeenCalledWith('business_profile', 'company_id', 'c-1')
    expect(screen.getByLabelText('Nicho')).toHaveValue('Marketing para dentistas')
    for (const h of ['Seu negócio', 'Seu público', 'Sua voz', 'Seu momento'])
      expect(screen.getByRole('heading', { name: h })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()

    await user.type(whatYouDo, 'Ajudo dentistas a lotar a agenda')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(patchBody()).toEqual({ what_you_do: 'Ajudo dentistas a lotar a agenda' }))
    const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/v1/business-profile'))!
    expect(call[1]?.method).toBe('PATCH')
    expect(await screen.findByText('Perfil salvo')).toBeInTheDocument()
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['business-profile', 'c-1'] }))
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['me'] })
  })

  it('shows saved values and sends single-choice chips as the enum value', async () => {
    db.row = { ...EMPTY_BUSINESS_PROFILE, company_id: 'c-1', audience: 'Dentistas de clínica pequena', pains: ['Agenda vazia'], market: 'b2c' }
    const user = userEvent.setup()
    renderForm()
    expect(await screen.findByLabelText('Quem é o público')).toHaveValue('Dentistas de clínica pequena')
    expect(screen.getByText('Agenda vazia')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'B2C' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'B2B' }))
    await user.click(screen.getByRole('button', { name: 'Todo dia' }))
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(patchBody()).toEqual({ market: 'b2b', weekly_videos: 'daily' }))
  })

  it('clearing a text field sends null', async () => {
    db.row = { ...EMPTY_BUSINESS_PROFILE, company_id: 'c-1', story: 'Comecei em 2019' }
    const user = userEvent.setup()
    renderForm()
    await user.clear(await screen.findByLabelText('História e diferencial'))
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(patchBody()).toEqual({ story: null }))
  })

  it('failed save shows the alert', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ error: 'boom' }), { status: 500 }))
    const user = userEvent.setup()
    renderForm()
    await user.type(await screen.findByLabelText('O que você faz'), 'x')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Não foi possível salvar o perfil de negócio')).toBeInTheDocument()
    expect(screen.getByText('Tente de novo em instantes.')).toBeInTheDocument()
  })
})

describe('requiredErrors', () => {
  it('requiredErrors flags empty required fields', () => {
    expect(requiredErrors('business', EMPTY_BUSINESS_PROFILE)).toEqual({
      niche: 'Informe seu nicho',
      what_you_do: 'Conte o que você faz',
    })
    expect(requiredErrors('business', { ...EMPTY_BUSINESS_PROFILE, niche: '  ', what_you_do: 'Algo' })).toEqual({
      niche: 'Informe seu nicho',
    })
    expect(requiredErrors('audience', EMPTY_BUSINESS_PROFILE)).toEqual({ audience: 'Descreva seu público' })
    expect(requiredErrors('audience', { ...EMPTY_BUSINESS_PROFILE, audience: 'Dentistas' })).toEqual({})
  })
})
