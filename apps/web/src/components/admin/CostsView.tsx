'use client'

import { Bot, CircleDollarSign, Database } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Alert, Badge, EmptyState, MetricCard, Select, Skeleton, Table, TBody, TCell, TH, THead, TRow } from '@/components/ui'
import { USAGE_CATEGORY_LABELS } from '@/lib/labels'
import { formatUsd } from '@/lib/money'
import { useUsageBreakdown, useUsageCompanies, useUsageMonths, type UsageMonth } from '@/lib/queries/admin'
import { useIsMobile } from '@/lib/use-is-mobile'

const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** "2026-10-01" → "outubro de 2026". */
export function formatMonth(month: string): string {
  return monthName.format(new Date(`${month.slice(0, 10)}T00:00:00Z`))
}

type Column<T> = { header: string; numeric?: boolean; cell: (row: T) => ReactNode }

/** Tabela no desktop; no celular, um cartão por linha (a primeira coluna é o título). */
function CostTable<T>({ label, rows, columns, rowKey }: { label: string; rows: T[]; columns: Column<T>[]; rowKey: (row: T) => string }) {
  const mobile = useIsMobile()
  const [first, ...rest] = columns
  if (mobile) {
    return (
      <ul aria-label={label} className="flex flex-col gap-2.5">
        {rows.map((r) => (
          <li key={rowKey(r)} className="flex flex-col gap-2 rounded-md border border-border bg-surface p-4">
            <div className="text-body font-medium text-text-primary">{first!.cell(r)}</div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-caption">
              {rest.map((c) => (
                <div key={c.header} className="contents">
                  <dt className="text-text-tertiary">{c.header}</dt>
                  <dd className="font-mono text-text-primary">{c.cell(r)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <Table aria-label={label}>
      <THead>
        <TRow className="border-b-0">
          {columns.map((c) => (
            <TH key={c.header} numeric={c.numeric}>
              {c.header}
            </TH>
          ))}
        </TRow>
      </THead>
      <TBody>
        {rows.map((r) => (
          <TRow key={rowKey(r)}>
            {columns.map((c) => (
              <TCell key={c.header} numeric={c.numeric}>
                {c.cell(r)}
              </TCell>
            ))}
          </TRow>
        ))}
      </TBody>
    </Table>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h2 className="font-display text-[16px] leading-6 font-medium text-text-primary">{title}</h2>
      {children}
    </section>
  )
}

const sum = (rows: UsageMonth[], key: 'total_usd' | 'ai_usd' | 'apify_usd') => rows.reduce((t, r) => t + Number(r[key]), 0)

/** Custos (Admin, só superadmin): quanto o Gemini e o Apify custaram, por mês, por conteúdo e por company. */
export function CostsView() {
  const [month, setMonth] = useState<string | null>(null)
  const [companyId, setCompanyId] = useState<string | null>(null)
  const months = useUsageMonths(companyId)
  const breakdown = useUsageBreakdown(month, companyId)
  const companies = useUsageCompanies(month)
  const companyList = useUsageCompanies(null)

  if (months.isPending) return <Skeleton className="h-64 w-full rounded-lg" />
  if (months.isError || breakdown.isError || companies.isError) {
    return <Alert tone="error" title="Não conseguimos carregar os custos" description="Tente de novo em instantes." />
  }

  const all = months.data
  if (all.length === 0 && companyId === null) {
    return (
      <EmptyState
        icon={CircleDollarSign}
        title="Nenhum gasto registrado ainda"
        description="Nenhum gasto registrado ainda. O registro começa no deploy desta versão."
      />
    )
  }

  const period = month ? all.filter((m) => m.month.slice(0, 10) === month) : all
  const named = (companyList.data ?? []).filter((c) => c.company_id !== null)

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 md:flex-row">
        <Select
          label="Mês"
          value={month ?? ''}
          onChange={(e) => setMonth(e.target.value || null)}
          wrapperClassName="md:w-60"
        >
          <option value="">Desde o início</option>
          {all.map((m) => (
            <option key={m.month} value={m.month.slice(0, 10)}>
              {formatMonth(m.month)}
            </option>
          ))}
        </Select>
        <Select
          label="Company"
          value={companyId ?? ''}
          onChange={(e) => {
            // O mês escolhido pode não existir na outra company: volta para "Desde o início".
            setCompanyId(e.target.value || null)
            setMonth(null)
          }}
          wrapperClassName="md:w-72"
        >
          <option value="">Todas</option>
          {named.map((c) => (
            <option key={c.company_id} value={c.company_id!}>
              {c.name ?? 'Company apagada'}
            </option>
          ))}
        </Select>
      </div>

      <div role="group" aria-label="Resumo do período" className="grid gap-3 md:grid-cols-3">
        <MetricCard label="Total" icon={CircleDollarSign} value={sum(period, 'total_usd')} format={formatUsd} />
        <MetricCard label="IA (Gemini)" icon={Bot} value={sum(period, 'ai_usd')} format={formatUsd} />
        <MetricCard label="Apify" icon={Database} value={sum(period, 'apify_usd')} format={formatUsd} />
      </div>
      {month && <p className="-mt-3 text-caption text-text-secondary">Desde o início: {formatUsd(sum(all, 'total_usd'))}</p>}

      <Section title="Por conteúdo">
        {breakdown.isPending ? (
          <Skeleton className="h-40 w-full rounded-lg" />
        ) : breakdown.data.length === 0 ? (
          <p className="text-sm text-text-secondary">Nenhum gasto neste período.</p>
        ) : (
          <CostTable
            label="Custo por tipo de conteúdo"
            rows={breakdown.data}
            rowKey={(r) => r.category}
            columns={[
              {
                header: 'Tipo',
                cell: (r) => (
                  <span className="inline-flex flex-wrap items-center gap-2">
                    {USAGE_CATEGORY_LABELS[r.category] ?? USAGE_CATEGORY_LABELS.other}
                    {r.unpriced_events > 0 && (
                      <Badge size="sm" tone="warning">
                        sem preço
                      </Badge>
                    )}
                  </span>
                ),
              },
              { header: 'Quantidade', numeric: true, cell: (r) => r.units },
              { header: 'Total', numeric: true, cell: (r) => formatUsd(Number(r.total_usd)) },
              { header: 'Média', numeric: true, cell: (r) => formatUsd(r.avg_usd === null ? null : Number(r.avg_usd)) },
              { header: 'IA', numeric: true, cell: (r) => formatUsd(Number(r.ai_usd)) },
              { header: 'Apify', numeric: true, cell: (r) => formatUsd(Number(r.apify_usd)) },
            ]}
          />
        )}
      </Section>

      <Section title="Por mês">
        <CostTable
          label="Custo por mês"
          rows={all}
          rowKey={(r) => r.month}
          columns={[
            { header: 'Mês', cell: (r) => <span className="capitalize">{formatMonth(r.month)}</span> },
            { header: 'Total', numeric: true, cell: (r) => formatUsd(Number(r.total_usd)) },
            { header: 'IA', numeric: true, cell: (r) => formatUsd(Number(r.ai_usd)) },
            { header: 'Apify', numeric: true, cell: (r) => formatUsd(Number(r.apify_usd)) },
          ]}
        />
      </Section>

      {companyId === null && companies.data && companies.data.length > 0 && (
        <Section title="Por company">
          <CostTable
            label="Custo por company"
            rows={companies.data}
            rowKey={(r) => r.company_id ?? 'none'}
            columns={[
              {
                header: 'Company',
                cell: (r) =>
                  r.company_id ? (
                    <button
                      type="button"
                      className="text-left underline-offset-2 hover:underline"
                      onClick={() => {
                        setCompanyId(r.company_id)
                        setMonth(null)
                      }}
                    >
                      {r.name ?? 'Company apagada'}
                    </button>
                  ) : (
                    <span className="text-text-secondary">Sem company (apagada ou fora de job)</span>
                  ),
              },
              { header: 'Total', numeric: true, cell: (r) => formatUsd(Number(r.total_usd)) },
              { header: 'IA', numeric: true, cell: (r) => formatUsd(Number(r.ai_usd)) },
              { header: 'Apify', numeric: true, cell: (r) => formatUsd(Number(r.apify_usd)) },
            ]}
          />
        </Section>
      )}
    </div>
  )
}
