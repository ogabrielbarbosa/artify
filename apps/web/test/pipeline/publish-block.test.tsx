import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render as rtlRender, screen, waitFor } from '@testing-library/react'
import type { ReactElement } from 'react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const qc = new QueryClient()
const wrap = (ui: ReactElement) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
const render = (ui: ReactElement) => {
  const r = rtlRender(wrap(ui))
  return { ...r, rerender: (u: ReactElement) => r.rerender(wrap(u)) }
}

const api = vi.hoisted(() => ({ calls: [] as { path: string; init: any }[] }))
vi.mock('../../src/lib/api', async (orig) => ({
  ...(await orig<object>()),
  apiFetch: vi.fn(async (path: string, init: any) => {
    api.calls.push({ path, init })
    return { warnings: [] }
  }),
}))
const jobs = vi.hoisted(() => ({ list: [] as { id: string }[] }))
vi.mock('../../src/lib/queries/jobs', () => ({ useActiveJobs: () => ({ jobs: jobs.list }) }))
vi.mock('@/components/ui', async (orig) => ({ ...(await orig<object>()), useToast: () => ({ toast: vi.fn() }) }))

const { PublishBlock } = (await import('../../src/components/pipeline/PublishBlock')) as any
const { PublishBadge } = await import('../../src/components/pipeline/PipelineCard')

const card = (o: Record<string, unknown> = {}) => ({
  id: 'k1',
  title: 'Reel',
  platform: 'instagram',
  format: 'reel',
  content: { caption: 'Primeira linha\nSegunda linha\nTerceira' },
  planned_for: null,
  publish_status: 'none',
  publish_error_code: null,
  publish_error: null,
  published_at: null,
  published_url: null,
  publish_job_id: null,
  ...o,
})
const video = { id: 'm1', kind: 'video', mime: 'video/mp4', bytes: 1000, width: 1, height: 1, duration_seconds: 30, position: 0, status: 'ready', path: 'p' }
const conn = { platform: 'instagram', status: 'active', can_publish: true, username: 'ogabarbosa' }

beforeEach(() => {
  api.calls = []
  jobs.list = []
})

function renderBlock(props: Record<string, unknown> = {}) {
  const onChanged = vi.fn()
  render(<PublishBlock companyId="c" card={card()} media={[video]} connection={conn} onChanged={onChanged} {...props} />)
  return { onChanged }
}

describe('PublishBlock', () => {
  it('pendências e link para conectar', () => {
    renderBlock({ media: [], connection: null })
    expect(screen.getByRole('list', { name: 'Pendências' })).toHaveTextContent('o reel precisa de 1 vídeo')
    expect(screen.getByRole('link', { name: 'Conectar em Minhas redes' })).toHaveAttribute('href', '/conexoes')
    expect(screen.getByRole('button', { name: 'Publicar agora' })).toBeDisabled()
  })

  it('publicar agora confirma mostrando rede, conta, formato, legenda e mídia', async () => {
    const { onChanged } = renderBlock()
    await userEvent.click(screen.getByRole('button', { name: 'Publicar agora' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('Instagram')
    expect(dialog).toHaveTextContent('@ogabarbosa')
    expect(dialog).toHaveTextContent('Primeira linha · Segunda linha')
    expect(dialog).toHaveTextContent('1 arquivo(s)')
    await userEvent.click(screen.getByRole('button', { name: 'Publicar' }))
    await waitFor(() => expect(api.calls[0]).toEqual({ path: '/v1/pipeline/k1/publish', init: { method: 'POST', json: {} } }))
    expect(onChanged).toHaveBeenCalled()
  })

  it('agendar sem data pede a data', async () => {
    renderBlock()
    await userEvent.click(screen.getByRole('button', { name: 'Agendar' }))
    expect(screen.getByLabelText('Data da publicação')).toBeInTheDocument()
  })

  it('agendado mostra cancelar', async () => {
    const { onChanged } = renderBlock({ card: card({ publish_status: 'scheduled', planned_for: '2026-10-27T21:00:00Z' }) })
    expect(screen.getByTestId('publish-status')).toHaveTextContent('Agendado · 27/10 18:00')
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar agendamento' }))
    await waitFor(() => expect(api.calls[0]).toEqual({ path: '/v1/pipeline/k1/schedule', init: { method: 'DELETE' } }))
    expect(onChanged).toHaveBeenCalled()
  })

  it('publish_unconfirmed exige a caixa e manda force', async () => {
    renderBlock({ card: card({ publish_status: 'failed', publish_error_code: 'publish_unconfirmed', publish_error: 'Confira no perfil' }) })
    const retry = screen.getByRole('button', { name: 'Tentar de novo' })
    expect(retry).toBeDisabled()
    await userEvent.click(screen.getByLabelText('Conferi e o post não saiu'))
    await userEvent.click(retry)
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }))
    await waitFor(() => expect(api.calls[0]!.init).toEqual({ method: 'POST', json: { force: true } }))
  })

  it('publicando e publicado', () => {
    renderBlock({ card: card({ publish_status: 'publishing' }) })
    expect(screen.getByTestId('publish-status')).toHaveTextContent('Publicando…')
    expect(screen.queryByRole('button', { name: 'Publicar agora' })).not.toBeInTheDocument()
  })

  it('publicado mostra a data e o link da rede', () => {
    renderBlock({
      card: card({ publish_status: 'published', published_at: '2026-10-23T21:00:00Z', published_url: 'https://www.instagram.com/reel/X/' }),
    })
    expect(screen.getByText(/Publicado em 23\/10 18:00/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Ver na rede/ })).toHaveAttribute('href', 'https://www.instagram.com/reel/X/')
  })

  it('job some dos ativos → relê o card', async () => {
    jobs.list = [{ id: 'j1' }]
    const onChanged = vi.fn()
    const props = { companyId: 'c', media: [video], connection: conn, onChanged }
    const { rerender } = render(<PublishBlock {...props} card={card({ publish_status: 'publishing', publish_job_id: 'j1' })} />)
    jobs.list = []
    rerender(<PublishBlock {...props} card={card({ publish_status: 'publishing', publish_job_id: 'j1', title: 'x' })} />)
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
  })
})

describe('PublishBadge', () => {
  it('falhou com tooltip e agendado com data', () => {
    const { rerender } = render(<PublishBadge card={{ ...card({ publish_status: 'failed', publish_error: 'Rede não conectada' }) } as never} />)
    expect(screen.getByText('Falhou')).toHaveAttribute('title', 'Rede não conectada')
    rerender(<PublishBadge card={card({ publish_status: 'scheduled', planned_for: '2026-10-27T21:00:00Z' }) as never} />)
    expect(screen.getByText(/Agendado 27\/10 18:00/)).toBeInTheDocument()
  })
})
