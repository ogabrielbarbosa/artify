import { EMPTY_BUSINESS_PROFILE } from '@repo/core/business-profile'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Router falso com a query da URL observável: `replace('/onboarding?passo=4')` re-renderiza a tela. */
const nav = vi.hoisted(() => {
  let search = ''
  const listeners = new Set<() => void>()
  return {
    getSearch: () => search,
    setSearch(next: string) {
      search = next
      listeners.forEach((l) => l())
    },
    subscribe(l: () => void) {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    push: vi.fn(),
    replace: vi.fn(),
  }
})
vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react')
  return {
    usePathname: () => '/onboarding',
    useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(nav.subscribe, nav.getSearch)),
  }
})

/** Linha de `business_profile` lida pelo Supabase falso; o PATCH falso escreve nela. */
const db = vi.hoisted(() => ({ row: null as Record<string, unknown> | null, niche: null as string | null }))
vi.mock('../../src/lib/supabase-browser', () => ({
  getSupabaseBrowser: () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'tok' } }, error: null }),
      refreshSession: async () => ({ data: { session: null }, error: new Error('no') }),
      signOut: async () => ({ error: null }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: db.row, error: null }) }),
      }),
    }),
  }),
}))

import OnboardingPage from '../../src/app/onboarding/page'
import { BusinessProfileBanner } from '../../src/components/home/BusinessProfileBanner'
import { AppProviders } from '../../src/components/shell/AppShell'
import { setActingCompany } from '../../src/lib/api'
import { useBusinessProfile } from '../../src/lib/queries/business-profile'

const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
let failPatch = false

async function api(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input))
  const route = `${init?.method ?? 'GET'} ${url.pathname}`
  if (route === 'GET /v1/me') {
    return json(200, {
      user: { id: 'u-1', email: 'ana@clinica.com', name: 'Ana', isPlatformAdmin: false },
      company: { id: 'c-1', name: 'Clínica Sorriso', niche: db.niche },
      actingAsAdmin: false,
      companies: [],
      ownAccount: { id: 'a-0', handle: 'clinicasorriso', status: 'active' },
    })
  }
  if (route === 'PATCH /v1/business-profile') {
    if (failPatch) return json(500, { error: 'boom' })
    const { niche, ...rest } = JSON.parse(String(init!.body)) as Record<string, unknown>
    if (niche !== undefined) db.niche = niche as string | null
    db.row = { ...EMPTY_BUSINESS_PROFILE, ...db.row, ...rest }
    return json(200, { business_profile: { ...db.row, niche: db.niche } })
  }
  return json(404, { error: 'not_found' })
}

const patches = () =>
  fetchMock.mock.calls
    .filter(([u, i]) => new URL(String(u)).pathname === '/v1/business-profile' && i?.method === 'PATCH')
    .map(([, i]) => JSON.parse(String(i!.body)) as Record<string, unknown>)

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://api.test')
  fetchMock.mockImplementation(api)
  vi.stubGlobal('fetch', fetchMock)
  setActingCompany(null)
  db.row = null
  db.niche = null
  failPatch = false
  localStorage.clear()
  nav.push.mockReset()
  nav.replace.mockReset()
  nav.setSearch('')
  nav.replace.mockImplementation((href: string) => {
    const url = new URL(href, 'http://web.test')
    if (url.pathname === '/onboarding') act(() => nav.setSearch(url.search))
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  fetchMock.mockReset()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function renderStep(n: number, heading: string) {
  nav.setSearch(`?passo=${n}`)
  const user = userEvent.setup()
  render(<OnboardingPage />)
  await screen.findByRole('heading', { name: heading })
  return user
}

describe('Onboarding: perfil de negócio', () => {
  it('step 3 blocks without required fields', async () => {
    const user = await renderStep(3, 'Seu negócio')
    expect(screen.getByText('PASSO 3 DE 8')).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Continuar' }))
    expect(await screen.findByText('Conte o que você faz')).toBeInTheDocument()
    expect(screen.getByText('Informe seu nicho')).toBeInTheDocument()
    expect(patches()).toHaveLength(0)
    expect(nav.replace).not.toHaveBeenCalledWith('/onboarding?passo=4')
  })

  it('step 3 saves only changed keys and advances', async () => {
    const user = await renderStep(3, 'Seu negócio')
    await user.type(await screen.findByLabelText('Nicho'), 'Marketing para dentistas')
    await user.type(screen.getByLabelText('O que você faz'), 'Ajudo dentistas a lotar a agenda')
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/onboarding?passo=4'))
    expect(patches()).toEqual([{ niche: 'Marketing para dentistas', what_you_do: 'Ajudo dentistas a lotar a agenda' }])
    expect(await screen.findByRole('heading', { name: 'Seu público' })).toBeInTheDocument()

    // Voltar mostra o que já foi salvo; Continuar sem mudar nada só avança.
    await user.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(await screen.findByLabelText('O que você faz')).toHaveValue('Ajudo dentistas a lotar a agenda')
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await screen.findByRole('heading', { name: 'Seu público' })
    expect(patches()).toHaveLength(1)
  })

  it('step 4 requires the audience', async () => {
    const user = await renderStep(4, 'Seu público')
    await user.click(await screen.findByRole('button', { name: 'Continuar' }))
    expect(await screen.findByText('Descreva seu público')).toBeInTheDocument()
    expect(patches()).toHaveLength(0)
  })

  it('failed save shows the alert and stays on the step', async () => {
    failPatch = true
    db.niche = 'Marketing para dentistas'
    const user = await renderStep(3, 'Seu negócio')
    await user.type(await screen.findByLabelText('O que você faz'), 'Ajudo dentistas')
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(await screen.findByText('Não foi possível salvar. Tente de novo.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Seu negócio' })).toBeInTheDocument()
    expect(nav.replace).not.toHaveBeenCalledWith('/onboarding?passo=4')
  })

  it('steps 5 and 6 can be skipped', async () => {
    const user = await renderStep(5, 'Sua voz')
    await user.click(await screen.findByRole('button', { name: 'Direto' }))
    await user.click(screen.getByRole('button', { name: 'Pular esta etapa' }))
    await screen.findByRole('heading', { name: 'Seu momento' })
    expect(nav.replace).toHaveBeenCalledWith('/onboarding?passo=6')
    await user.click(screen.getByRole('button', { name: 'Pular esta etapa' }))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/onboarding?passo=7'))
    expect(nav.push).not.toHaveBeenCalledWith('/')
    expect(patches()).toHaveLength(0)
  })

  it('step 6 Continuar saves and goes to step 7 (Suas redes)', async () => {
    const user = await renderStep(6, 'Seu momento')
    await user.click(await screen.findByRole('button', { name: 'Todo dia' }))
    expect(screen.queryByRole('button', { name: 'Concluir' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/onboarding?passo=7'))
    expect(patches()).toEqual([{ weekly_videos: 'daily' }])
  })
})

describe('BusinessProfileBanner', () => {
  const TITLE = 'Complete seu perfil de negócio'
  /** Mesmo cache do banner: aparece quando a query do perfil terminou de carregar. */
  function ProfileLoaded() {
    const profile = useBusinessProfile()
    return profile.data ? <span data-testid="profile-loaded" /> : null
  }
  function renderBanner() {
    return render(
      <AppProviders>
        <BusinessProfileBanner />
        <ProfileLoaded />
      </AppProviders>,
    )
  }

  it('banner hides when filled or dismissed', async () => {
    const user = userEvent.setup()
    const { unmount } = renderBanner()
    expect(await screen.findByText(TITLE)).toBeInTheDocument()
    expect(
      screen.getByText('Seu assistente escreve melhor quando sabe o que você faz, para quem e como você fala.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Completar/ })).toHaveAttribute('href', '/configuracoes#meu-negocio')

    await user.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument()
    expect(localStorage.getItem('autorai:business-banner-dismissed:c-1')).toBe('1')
    unmount()

    // Fechado continua fechado.
    renderBanner()
    await screen.findByTestId('profile-loaded')
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument()
  })

  it('banner hides when the profile is filled', async () => {
    db.row = { ...EMPTY_BUSINESS_PROFILE, what_you_do: 'Ajudo dentistas', audience: 'Dentistas' }
    renderBanner()
    await screen.findByTestId('profile-loaded')
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument()
  })

  it('banner survives a broken localStorage', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const user = userEvent.setup()
    renderBanner()
    await user.click(await screen.findByRole('button', { name: 'Fechar' }))
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument()
  })
})
