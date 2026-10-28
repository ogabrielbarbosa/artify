import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PROMPTS } from '@repo/core/mcp-prompts'

vi.mock('next/navigation', () => ({
  usePathname: () => '/conexoes/assistente',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}))

type Row = Record<string, unknown>
type Grant = { client: { id: string; name: string; uri: string; logo_uri: string }; scopes: string[]; granted_at: string }

/** Concessões OAuth e auditoria do MCP lidas pelo Supabase falso. */
const db = vi.hoisted(() => ({
  grants: [] as Grant[],
  audit: [] as Row[],
  filters: [] as [string, string, unknown][],
  queries: [] as string[],
  revoke: null as unknown as (opts: { clientId: string }) => Promise<{ data: object | null; error: Error | null }>,
}))

vi.mock('../../src/lib/supabase-browser', () => {
  function builder(table: string) {
    const eqs: [string, unknown][] = []
    const ins: [string, unknown[]][] = []
    let max = Infinity
    db.queries.push(table)
    const b = {
      select: () => b,
      in: (col: string, values: unknown[]) => {
        ins.push([col, values])
        db.filters.push([table, col, values])
        return b
      },
      eq: (col: string, value: unknown) => {
        eqs.push([col, value])
        db.filters.push([table, col, value])
        return b
      },
      order: () => b,
      limit: (n: number) => {
        max = n
        return b
      },
      then: (resolve: (r: { data: Row[]; error: null }) => unknown) => {
        const rows = (table === 'mcp_audit_log' ? db.audit : [])
          .filter((r) => eqs.every(([col, v]) => r[col] === v) && ins.every(([col, vs]) => vs.includes(r[col])))
          .sort((a, z) => String(z.created_at).localeCompare(String(a.created_at)))
          .slice(0, max)
        return Promise.resolve({ data: rows, error: null }).then(resolve)
      },
    }
    return b
  }
  return {
    getSupabaseBrowser: () => ({
      auth: {
        getSession: async () => ({ data: { session: { access_token: 'tok' } }, error: null }),
        oauth: {
          listGrants: async () => ({ data: db.grants, error: null }),
          revokeGrant: (opts: { clientId: string }) => db.revoke(opts),
        },
      },
      from: (table: string) => builder(table),
    }),
  }
})

vi.mock('../../src/lib/workspace', () => ({
  useWorkspace: () => ({
    userId: 'u-1',
    email: 'gabriel@clinicasorriso.com.br',
    name: 'Gabriel Barbosa',
    isPlatformAdmin: false,
    companyId: 'c-1',
    companyName: 'Clínica Sorriso',
    niche: null,
    actingAsAdmin: false,
    ownAccount: null,
  }),
}))

import ConectarPage from '../../src/app/(app)/conexoes/assistente/page'
import { PROMPT_ASKS } from '../../src/components/connect/asks'
import { ToastProvider } from '../../src/components/ui'

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <ConectarPage />
      </ToastProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_MCP_URL = 'https://mcp.exemplo.dev/mcp'
  db.grants = []
  db.audit = []
  db.filters = []
  db.queries = []
  db.revoke = vi.fn(async () => {
    db.grants = []
    return { data: {}, error: null }
  })
})
afterEach(() => {
  vi.clearAllMocks()
})

describe('Conexões → Assistente', () => {
  it('copia a URL do MCP', async () => {
    const user = userEvent.setup()
    renderPage()
    expect(screen.getByText('https://mcp.exemplo.dev/mcp')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copiar a URL do MCP' }))
    expect(await navigator.clipboard.readText()).toBe('https://mcp.exemplo.dev/mcp')
    expect(await screen.findByRole('button', { name: 'Copiar a URL do MCP' })).toHaveTextContent('Copiado')
  })

  it('"O que pedir" mostra os 10 métodos, cada um com uma frase de exemplo para copiar', async () => {
    const user = userEvent.setup()
    renderPage()
    const list = screen.getByRole('list', { name: 'O que pedir' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(PROMPTS.length)
    for (const p of PROMPTS) {
      expect(within(list).getByText(p.title)).toBeInTheDocument()
      expect(PROMPT_ASKS[p.name], `frase de exemplo de ${p.name}`).toBeTruthy()
    }
    // Não promete menu de prompts (o ChatGPT não tem) nem mostra o /nome.
    expect(screen.queryByText(/aparecem no menu do seu assistente/i)).not.toBeInTheDocument()
    expect(within(list).queryByText('gerar_ideias')).not.toBeInTheDocument()
    await user.click(within(list).getByRole('button', { name: 'Copiar o pedido: Escrever carrossel' }))
    expect(await navigator.clipboard.readText()).toBe(PROMPT_ASKS.escrever_carrossel)
  })

  it('mostra como conectar em cada cliente, com o aviso do Developer Mode no ChatGPT', async () => {
    const user = userEvent.setup()
    renderPage()
    expect(screen.getByText('No ChatGPT, exige Developer Mode')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Abrir os conectores do ChatGPT/ })).toHaveAttribute('href', expect.stringContaining('chatgpt.com'))
    await user.click(screen.getByRole('tab', { name: 'Claude' }))
    expect(screen.getByRole('link', { name: /Abrir os conectores do Claude/ })).toHaveAttribute('href', 'https://claude.ai/settings/connectors')
    await user.click(screen.getByRole('tab', { name: 'Claude Code' }))
    expect(screen.getByText(/claude mcp add --transport http autor-ai https:\/\/mcp\.exemplo\.dev\/mcp/)).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Cursor' }))
    expect(screen.getByText(/"url": "https:\/\/mcp\.exemplo\.dev\/mcp"/)).toBeInTheDocument()
    expect(screen.getByText(/Outra IA\?/)).toBeInTheDocument()
  })

  it('apps conectados mostra último uso do audit log e Revogar pede confirmação', async () => {
    const user = userEvent.setup()
    db.grants = [
      { client: { id: 'cl-gpt', name: 'ChatGPT', uri: '', logo_uri: '' }, scopes: ['email'], granted_at: '2026-10-12T15:00:00Z' },
      { client: { id: 'cl-x', name: 'Meu Agente', uri: '', logo_uri: '' }, scopes: ['email'], granted_at: '2026-10-03T15:00:00Z' },
    ]
    db.audit = [
      { profile_id: 'u-1', client_id: 'cl-gpt', created_at: hoursAgo(30) },
      { profile_id: 'u-1', client_id: 'cl-gpt', created_at: hoursAgo(2) },
      // De outro usuário (superadmin vê pela RLS): não conta.
      { profile_id: 'u-2', client_id: 'cl-x', created_at: hoursAgo(1) },
    ]
    renderPage()
    const list = await screen.findByRole('list', { name: 'Apps conectados' })
    const gpt = within(list).getByRole('listitem', { name: 'ChatGPT' })
    expect(within(gpt).getByText(/12 out/)).toBeInTheDocument()
    expect(within(gpt).getByText(/há 2 h/)).toBeInTheDocument()
    expect(within(gpt).getByRole('img', { name: 'ChatGPT' })).toHaveAttribute('src', '/ai/chatgpt.svg')
    const other = within(list).getByRole('listitem', { name: 'Meu Agente' })
    expect(within(other).getByText(/Nunca usado/)).toBeInTheDocument()
    expect(db.filters).toContainEqual(['mcp_audit_log', 'profile_id', 'u-1'])
    // Último uso de todos os apps numa consulta só (sem N+1).
    expect(db.queries.filter((t) => t === 'mcp_audit_log')).toHaveLength(1)
    expect(db.filters).toContainEqual(['mcp_audit_log', 'client_id', ['cl-gpt', 'cl-x']])
    expect(screen.getByText('2 ativos')).toBeInTheDocument()

    await user.click(within(gpt).getByRole('button', { name: 'Revogar o acesso do ChatGPT' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Revogar o acesso do ChatGPT?' })
    expect(db.revoke).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'Revogar acesso' }))
    await waitFor(() => expect(db.revoke).toHaveBeenCalledWith({ clientId: 'cl-gpt' }))
    expect(await screen.findByText('Nenhum assistente conectado ainda')).toBeInTheDocument()
  })

  it('sem apps conectados mostra o estado vazio', async () => {
    renderPage()
    expect(await screen.findByText('Nenhum assistente conectado ainda')).toBeInTheDocument()
  })
})
