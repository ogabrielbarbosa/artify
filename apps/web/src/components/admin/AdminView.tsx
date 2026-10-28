'use client'

import { useMemo, useState } from 'react'
import { Alert, SearchInput, Segmented, Skeleton } from '@/components/ui'
import { filterCompanies, useAdminCompanies } from '@/lib/queries/admin'
import { AccessLog } from './AccessLog'
import { CompaniesTable } from './CompaniesTable'
import { CostsView } from './CostsView'

type Tab = 'companies' | 'costs' | 'log'

/** Corpo do Admin: Companies (com busca), Custos e Log de acessos. */
export function AdminView() {
  const companies = useAdminCompanies()
  const [tab, setTab] = useState<Tab>('companies')
  const [query, setQuery] = useState('')
  const visible = useMemo(() => filterCompanies(companies.data ?? [], query), [companies.data, query])

  return (
    <div className="flex flex-col gap-5 px-4 pt-5 pb-12 md:px-8 md:pt-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Segmented<Tab>
          label="Seção do admin"
          value={tab}
          onValueChange={setTab}
          options={[
            { value: 'companies', label: companies.data ? `Companies · ${companies.data.length}` : 'Companies' },
            { value: 'costs', label: 'Custos' },
            { value: 'log', label: 'Log de acessos' },
          ]}
        />
        {tab === 'companies' && (
          <SearchInput
            aria-label="Buscar company"
            placeholder="Buscar por nome ou e-mail"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            wrapperClassName="md:w-85"
            className="rounded-pill"
          />
        )}
      </div>

      {tab === 'companies' ? (
        <>
          {companies.isPending && <Skeleton className="h-64 w-full rounded-lg" />}
          {companies.isError && (
            <Alert tone="error" title="Não conseguimos carregar os clientes" description="Tente de novo em instantes." />
          )}
          {companies.data && <CompaniesTable companies={visible} filtered={query.trim() !== '' && companies.data.length > 0} />}
          <section aria-label="Log de acessos recentes" className="flex flex-col gap-3 pt-3">
            <h2 className="font-display text-[16px] leading-6 font-medium text-text-primary">Log de acessos recentes</h2>
            <AccessLog limit={5} />
          </section>
        </>
      ) : tab === 'costs' ? (
        <CostsView />
      ) : (
        <AccessLog limit={100} />
      )}
    </div>
  )
}
