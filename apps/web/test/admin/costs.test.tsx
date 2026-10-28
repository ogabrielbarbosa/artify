import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  months: [] as Record<string, unknown>[],
  breakdown: [] as Record<string, unknown>[],
  companies: [] as Record<string, unknown>[],
  calls: [] as { fn: string; args: unknown }[],
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
vi.mock('../../src/lib/workspace', () => ({
  useWorkspace: () => ({ userId: 'u-1', isPlatformAdmin: true, companyId: 'c-own', companyName: 'Liderhub' }),
  enterCompany: vi.fn(),
}))
vi.mock('../../src/lib/supabase-browser', () => ({
  getSupabaseBrowser: () => ({
    rpc: async (fn: string, args: unknown) => {
      h.calls.push({ fn, args })
      const data =
        fn === 'admin_usage_months'
          ? h.months
          : fn === 'admin_usage_breakdown'
            ? h.breakdown
            : fn === 'admin_usage_companies'
              ? h.companies
              : []
      return { data, error: null }
    },
    from: () => {
      const b = { select: () => b, order: () => b, limit: async () => ({ data: [], error: null }) }
      return b
    },
  }),
}))

import AdminPage from '../../src/app/(app)/admin/page'
import { ToastProvider } from '../../src/components/ui'
import { formatUsd } from '../../src/lib/money'

const summary = () => n(screen.getByRole('group', { name: 'Resumo do período' }).textContent!)

// O Intl separa "US$" do número com espaço não separável.
const n = (s: string) => s.replace(/ /g, ' ')

async function openCosts() {
  const user = userEvent.setup()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <AdminPage />
      </ToastProvider>
    </QueryClientProvider>,
  )
  await user.click(screen.getByRole('radio', { name: 'Custos' }))
  return user
}

beforeEach(() => {
  h.calls.length = 0
  h.months = [
    { month: '2026-10-01', total_usd: 6.4, ai_usd: 6, apify_usd: 0.4, unpriced_events: 1 },
    { month: '2026-09-01', total_usd: 1, ai_usd: 1, apify_usd: 0, unpriced_events: 0 },
  ]
  h.breakdown = [
    { category: 'post_video', units: 2, total_usd: 0.9, ai_usd: 0.9, apify_usd: 0, avg_usd: 0.45, unpriced_events: 0 },
    { category: 'research', units: 1, total_usd: 0.0042, ai_usd: 0.0042, apify_usd: 0, avg_usd: 0.0042, unpriced_events: 1 },
  ]
  h.companies = [
    { company_id: 'c-1', name: 'Clínica Sorriso', total_usd: 6, ai_usd: 5.6, apify_usd: 0.4 },
    { company_id: null, name: null, total_usd: 0.4, ai_usd: 0.4, apify_usd: 0 },
  ]
})

describe('formatUsd', () => {
  it('formata dólar com 2 casas e até 4 abaixo de um centavo', () => {
    expect(n(formatUsd(3.6))).toBe('US$ 3,60')
    expect(n(formatUsd(0.0042))).toBe('US$ 0,0042')
    expect(n(formatUsd(0))).toBe('US$ 0,00')
    expect(formatUsd(null)).toBe('—')
  })
})

describe('Admin · Custos', () => {
  it('mostra total, IA e Apify e o custo por conteúdo com a média', async () => {
    await openCosts()
    const table = await screen.findByRole('table', { name: 'Custo por tipo de conteúdo' })
    const row = within(table).getByText('Reel / vídeo analisado').closest('tr')!
    expect(n(row.textContent!)).toContain('2')
    expect(n(row.textContent!)).toContain('US$ 0,90')
    expect(n(row.textContent!)).toContain('US$ 0,45')
    // Desde o início = soma dos meses.
    expect(summary()).toContain('US$ 7,40')
    const research = within(table).getByText('Pesquisa do dia').closest('tr')!
    expect(within(research).getByText('sem preço')).toBeInTheDocument()
    expect(n(research.textContent!)).toContain('US$ 0,0042')
  })

  it('escolher um mês filtra os números e pede o detalhe daquele mês', async () => {
    const user = await openCosts()
    await screen.findByRole('table', { name: 'Custo por tipo de conteúdo' })
    await user.selectOptions(screen.getByLabelText('Mês'), '2026-09-01')
    expect(summary()).toContain('US$ 1,00')
    expect(n(screen.getByText(/Desde o início:/).textContent!)).toContain('US$ 7,40')
    expect(h.calls).toContainEqual({ fn: 'admin_usage_breakdown', args: { p_month: '2026-09-01' } })
  })

  it('clicar na company filtra por ela', async () => {
    const user = await openCosts()
    const table = await screen.findByRole('table', { name: 'Custo por company' })
    await user.click(within(table).getByRole('button', { name: 'Clínica Sorriso' }))
    expect(h.calls).toContainEqual({ fn: 'admin_usage_breakdown', args: { p_company: 'c-1' } })
    expect(within(table).queryByText('Sem company (apagada ou fora de job)')).not.toBeInTheDocument()
  })

  it('trocar de company volta o mês para "Desde o início"', async () => {
    const user = await openCosts()
    await screen.findByRole('table', { name: 'Custo por tipo de conteúdo' })
    await user.selectOptions(screen.getByLabelText('Mês'), '2026-09-01')
    await user.selectOptions(screen.getByLabelText('Company'), 'c-1')
    expect(screen.getByLabelText('Mês')).toHaveValue('')
    expect(h.calls).toContainEqual({ fn: 'admin_usage_breakdown', args: { p_company: 'c-1' } })
  })

  it('sem nenhum gasto, explica que o registro começa no deploy', async () => {
    h.months = []
    h.breakdown = []
    h.companies = []
    await openCosts()
    expect(await screen.findByText('Nenhum gasto registrado ainda. O registro começa no deploy desta versão.')).toBeInTheDocument()
  })
})
