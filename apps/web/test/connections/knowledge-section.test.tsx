import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
const db = vi.hoisted(() => ({ items: [] as Row[], filters: [] as [string, unknown][] }))
vi.mock('../../src/lib/supabase-browser', () => {
  function builder() {
    const b = {
      select: () => b,
      eq: (col: string, v: unknown) => {
        db.filters.push([col, v])
        return b
      },
      order: () => b,
      limit: () => b,
      then: (resolve: (r: { data: Row[]; error: null }) => unknown) => Promise.resolve({ data: db.items, error: null }).then(resolve),
    }
    return b
  }
  return { getSupabaseBrowser: () => ({ from: () => builder() }) }
})
const api = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('../../src/lib/api', async (orig) => ({ ...(await orig<object>()), apiFetch: api.fetch }))
vi.mock('../../src/lib/workspace', () => ({ useWorkspace: () => ({ companyId: 'c1' }) }))

const { KnowledgeSection } = await import('../../src/components/connections/KnowledgeSection')

const base = {
  input: 'url',
  url: 'https://scielo.br/a',
  status: 'ready',
  error: null,
  duplicate_of_id: null,
  kind: 'pdf',
  title: null,
  authors: [],
  year: null,
  venue: null,
  doi: null,
  abstract: null,
  no_text: false,
  file_bytes: 1000,
  file_path: 'c1/x.pdf',
  created_at: '2026-10-29T12:00:00Z',
  processed_at: null,
}

function renderSection() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <KnowledgeSection activeJobs={[]} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  db.items = []
  db.filters = []
  api.fetch.mockReset()
})

describe('KnowledgeSection', () => {
  it('vazio convida a colar um link e filtra pela company', async () => {
    renderSection()
    expect(await screen.findByText(/Nada na base ainda/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Base de conhecimento' })).toBeInTheDocument()
    expect(db.filters).toContainEqual(['company_id', 'c1'])
  })

  it('mostra lendo, falha com a dica e o item pronto', async () => {
    db.items = [
      { ...base, id: '1', status: 'processing', url: 'https://cdn.org/lendo.pdf', kind: null, file_path: null },
      { ...base, id: '2', status: 'failed', error: 'login_required', url: 'https://capes.gov.br/x', file_path: null },
      { ...base, id: '3', title: 'Sono e desempenho', authors: ['Ana Pereira', 'Carlos Lima'], year: 2019, venue: 'Rev Saúde Pública' },
      { ...base, id: '4', title: 'Escaneado', no_text: true },
    ]
    renderSection()
    expect(await screen.findByText('Lendo…')).toBeInTheDocument()
    expect(screen.getByText(/o link pede login\. Baixe o PDF e use Enviar PDF\./)).toBeInTheDocument()
    expect(screen.getByText('Sono e desempenho')).toBeInTheDocument()
    expect(screen.getByText('Ana Pereira, Carlos Lima · 2019 · Rev Saúde Pública')).toBeInTheDocument()
    expect(screen.getByText('Sem texto (PDF escaneado)')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Abrir' })).toHaveLength(2)
  })

  it('colar e Adicionar chama a api', async () => {
    api.fetch.mockResolvedValue({ item: { id: 'n' }, jobId: 'j' })
    renderSection()
    await screen.findByText(/Nada na base ainda/)
    await userEvent.type(screen.getByPlaceholderText('Cole o link do artigo, PDF ou página'), 'https://scielo.br/b')
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar' }))
    await waitFor(() =>
      expect(api.fetch).toHaveBeenCalledWith('/v1/knowledge', { method: 'POST', json: { url: 'https://scielo.br/b' }, companyId: 'c1' }),
    )
  })

  it('Apagar pede confirmação e apaga', async () => {
    db.items = [{ ...base, id: '3', title: 'Sono e desempenho' }]
    api.fetch.mockResolvedValue(undefined)
    renderSection()
    await userEvent.click(await screen.findByRole('button', { name: 'Apagar Sono e desempenho' }))
    expect(screen.getByText('Apagar da base? Não dá para desfazer.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Apagar' }))
    await waitFor(() => expect(api.fetch).toHaveBeenCalledWith('/v1/knowledge/3', { method: 'DELETE', companyId: 'c1' }))
  })
})
