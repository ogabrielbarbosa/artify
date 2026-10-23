import { EMPTY_BUSINESS_PROFILE } from '@repo/core/business-profile'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
const db = vi.hoisted(() => ({
  profile: null as Row | null,
  activeJobs: [] as Row[],
  lastJob: null as Row | null,
}))

vi.mock('../../src/lib/supabase-browser', () => {
  function builder(table: string) {
    const eqs: [string, unknown][] = []
    let inStatus = false
    const b = {
      select: () => b,
      eq: (col: string, v: unknown) => (eqs.push([col, v]), b),
      in: () => ((inStatus = true), b),
      order: () => b,
      limit: () => b,
      maybeSingle: async () => {
        if (table === 'business_profile') return { data: db.profile, error: null }
        if (table === 'job') return { data: db.lastJob, error: null }
        return { data: null, error: null }
      },
      then: (resolve: (r: { data: Row[]; error: null }) => unknown) =>
        Promise.resolve({ data: table === 'job' && inStatus ? db.activeJobs : [], error: null }).then(resolve),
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
      from: builder,
      channel: () => channel,
      removeChannel: async () => {},
    }),
  }
})
vi.mock('../../src/lib/workspace', () => ({
  useWorkspace: () => ({
    userId: 'u-1',
    email: 'g@x.dev',
    name: 'Gabriel',
    isPlatformAdmin: false,
    companyId: 'c-1',
    companyName: 'Clínica',
    niche: null,
    actingAsAdmin: false,
    ownAccount: null,
  }),
}))

import { VoiceGuideSection } from '../../src/components/business/BusinessSections'
import { ToastProvider } from '../../src/components/ui'
import { activeJobsKey } from '../../src/lib/queries/jobs'

const fetchMock = vi.fn<typeof fetch>()
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function renderSection() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <VoiceGuideSection />
      </ToastProvider>
    </QueryClientProvider>,
  )
  return qc
}

const calls = (suffix: string) => fetchMock.mock.calls.filter(([url]) => String(url).endsWith(suffix))
const guide = (over: Row) => ({ ...EMPTY_BUSINESS_PROFILE, company_id: 'c-1', ...over })

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = 'http://api.test'
  db.profile = null
  db.activeJobs = []
  db.lastJob = null
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockImplementation(async (input, init) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as Row) : {}
    if (String(input).endsWith('/v1/business-profile/voice-guide')) return json({ job_id: 'j-1' }, 202)
    if (String(input).endsWith('/v1/business-profile')) return json({ business_profile: { ...EMPTY_BUSINESS_PROFILE, ...body } })
    return new Response(null, { status: 404 })
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Guia de voz', () => {
  it('sem guia e sem posts: explica e só deixa salvar', async () => {
    renderSection()
    expect(
      await screen.findByText(
        'Assim que 5 posts seus forem analisados, montamos o guia a partir deles. Você também pode escrever o seu.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Salvar guia' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Gerar de novo' })).not.toBeInTheDocument()
  })

  it('gerando: aviso e textarea só leitura', async () => {
    db.profile = guide({ voice_guide: 'antigo', voice_guide_source: 'auto', voice_guide_updated_at: '2026-10-23T15:00:00Z' })
    db.activeJobs = [{ id: 'j', kind: 'voice_guide', status: 'running', progress: 0, total: null, account_id: null, created_at: '2026-10-23T15:00:00Z', account: null }]
    renderSection()
    expect(await screen.findByText('Gerando a partir dos seus posts…')).toBeInTheDocument()
    expect(screen.getByLabelText('Guia de voz')).toHaveAttribute('readonly')
  })

  it('automático: data, salvar e gerar de novo sem confirmação', async () => {
    db.profile = guide({ voice_guide: 'Fala direto.', voice_guide_source: 'auto', voice_guide_updated_at: '2026-10-23T15:00:00Z' })
    const user = userEvent.setup()
    renderSection()
    expect(await screen.findByText('Gerado dos seus posts em 23/10')).toBeInTheDocument()
    expect(screen.getByLabelText('Guia de voz')).toHaveValue('Fala direto.')
    await user.click(screen.getByRole('button', { name: 'Gerar de novo' }))
    await waitFor(() => expect(calls('/v1/business-profile/voice-guide')).toHaveLength(1))
    expect(calls('/v1/business-profile/voice-guide')[0]![1]?.method).toBe('POST')
  })

  it('editado: selo e gerar de novo pede confirmação', async () => {
    db.profile = guide({ voice_guide: 'Meu guia.', voice_guide_source: 'manual', voice_guide_updated_at: '2026-10-23T15:00:00Z' })
    const user = userEvent.setup()
    renderSection()
    expect(await screen.findByText('Editado por você: o autor.ai não muda mais')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Gerar de novo' }))
    expect(await screen.findByText('Isso substitui o que você escreveu.')).toBeInTheDocument()
    expect(calls('/v1/business-profile/voice-guide')).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Substituir' }))
    await waitFor(() => expect(calls('/v1/business-profile/voice-guide')).toHaveLength(1))
  })

  it('falhou por falta de posts: avisa', async () => {
    db.lastJob = { id: 'j', status: 'failed', error: 'not_enough_posts' }
    renderSection()
    expect(await screen.findByText('Ainda não há posts seus com texto suficiente.')).toBeInTheDocument()
  })

  it('salvar manda o texto; vazio manda null; contador e limite de 4000', async () => {
    db.profile = guide({ voice_guide: 'Fala direto.', voice_guide_source: 'auto', voice_guide_updated_at: '2026-10-23T15:00:00Z' })
    const user = userEvent.setup()
    renderSection()
    const area = await screen.findByLabelText('Guia de voz')
    expect(area).toHaveAttribute('maxLength', '4000')
    expect(screen.getByText('12/4000')).toBeInTheDocument()
    await user.type(area, ' Sempre.')
    await user.click(screen.getByRole('button', { name: 'Salvar guia' }))
    await waitFor(() => expect(calls('/v1/business-profile')).toHaveLength(1))
    expect(JSON.parse(String(calls('/v1/business-profile')[0]![1]?.body))).toEqual({ voice_guide: 'Fala direto. Sempre.' })

    await user.clear(area)
    await user.click(screen.getByRole('button', { name: 'Salvar guia' }))
    await waitFor(() => expect(calls('/v1/business-profile')).toHaveLength(2))
    expect(JSON.parse(String(calls('/v1/business-profile')[1]![1]?.body))).toEqual({ voice_guide: null })
  })

  it('quando o job sai da fila, relê o guia (texto novo) e o último job (falhou)', async () => {
    db.profile = guide({ voice_guide: 'antigo', voice_guide_source: 'auto', voice_guide_updated_at: '2026-10-20T15:00:00Z' })
    db.activeJobs = [{ id: 'j', kind: 'voice_guide', status: 'running', progress: 0, total: null, account_id: null, created_at: '2026-10-23T15:00:00Z', account: null }]
    const qc = renderSection()
    expect(await screen.findByText('Gerando a partir dos seus posts…')).toBeInTheDocument()
    db.profile = guide({ voice_guide: 'novo guia', voice_guide_source: 'auto', voice_guide_updated_at: '2026-10-23T16:00:00Z' })
    db.activeJobs = []
    act(() => qc.setQueryData(activeJobsKey('c-1'), []))
    expect(await screen.findByText('Gerado dos seus posts em 23/10')).toBeInTheDocument()
    expect(screen.getByLabelText('Guia de voz')).toHaveValue('novo guia')
  })
})

