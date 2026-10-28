'use client'

import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import type { AccountStatus } from '../labels'
import { getSupabaseBrowser } from '../supabase-browser'

/** Linha de `admin_companies()` (a função devolve nulo onde não há conta própria, job ou login). */
export type AdminCompany = {
  company_id: string
  name: string
  owner_email: string | null
  created_at: string
  own_handle: string | null
  own_status: AccountStatus | null
  rivals: number
  posts: number
  last_job_at: string | null
  owner_last_sign_in_at: string | null
}

export type AdminLogEntry = {
  id: string
  action: string
  created_at: string
  company: { name: string } | null
  admin: { email: string | null } | null
}

/** Linha de `admin_usage_months()`. O PostgREST devolve `numeric` como número. */
export type UsageMonth = { month: string; total_usd: number; ai_usd: number; apify_usd: number; unpriced_events: number }

/** Linha de `admin_usage_breakdown()`: um tipo de conteúdo com unidades, total e média. */
export type UsageCategory = {
  category: string
  units: number
  total_usd: number
  ai_usd: number
  apify_usd: number
  avg_usd: number | null
  unpriced_events: number
}

/** Linha de `admin_usage_companies()`; `name` nulo = company apagada ou chamada fora de job. */
export type UsageCompany = { company_id: string | null; name: string | null; total_usd: number; ai_usd: number; apify_usd: number }

export const adminCompaniesKey = ['admin', 'companies'] as const
export const adminLogKey = ['admin', 'log'] as const

/** Companies para o superadmin. É global (não por workspace): a função confere o superadmin e levanta 42501. */
export function useAdminCompanies(): UseQueryResult<AdminCompany[]> {
  return useQuery({
    queryKey: adminCompaniesKey,
    queryFn: async () => {
      const { data, error } = await getSupabaseBrowser().rpc('admin_companies')
      if (error) throw error
      return (data ?? []) as unknown as AdminCompany[]
    },
  })
}

/** Acessos recentes (mais novos primeiro) com o nome da company e o e-mail do admin. Só superadmin lê a tabela. */
export function useAdminLog(limit: number): UseQueryResult<AdminLogEntry[]> {
  return useQuery({
    queryKey: [...adminLogKey, limit],
    queryFn: async () => {
      const { data, error } = await getSupabaseBrowser()
        .from('admin_access_log')
        .select(
          'id, action, created_at, company:company!admin_access_log_company_id_fkey(name), admin:profile!admin_access_log_admin_profile_id_fkey(email)',
        )
        .order('created_at', { ascending: false })
        .limit(limit)
      if (error) throw error
      return (data ?? []) as unknown as AdminLogEntry[]
    },
  })
}

/** Busca por nome da company ou e-mail do dono (sem acento nem caixa). */
export function filterCompanies(companies: AdminCompany[], query: string): AdminCompany[] {
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const q = norm(query.trim())
  if (!q) return companies
  return companies.filter((c) => norm(c.name).includes(q) || norm(c.owner_email ?? '').includes(q))
}

const usageKey = ['admin', 'usage'] as const

/** Custos por mês (mais novo primeiro). `companyId` nulo = todas. Só superadmin (42501 para os demais). */
export function useUsageMonths(companyId: string | null): UseQueryResult<UsageMonth[]> {
  return useQuery({
    queryKey: [...usageKey, 'months', companyId],
    queryFn: async () => {
      const { data, error } = await getSupabaseBrowser().rpc('admin_usage_months', companyId ? { p_company: companyId } : {})
      if (error) throw error
      return (data ?? []) as unknown as UsageMonth[]
    },
  })
}

/** Custos por tipo de conteúdo no mês (`YYYY-MM-01`; nulo = desde o início). */
export function useUsageBreakdown(month: string | null, companyId: string | null): UseQueryResult<UsageCategory[]> {
  return useQuery({
    queryKey: [...usageKey, 'breakdown', month, companyId],
    queryFn: async () => {
      const { data, error } = await getSupabaseBrowser().rpc('admin_usage_breakdown', {
        ...(month ? { p_month: month } : {}),
        ...(companyId ? { p_company: companyId } : {}),
      })
      if (error) throw error
      return (data ?? []) as unknown as UsageCategory[]
    },
  })
}

/** Custos por company no mês (nulo = desde o início). */
export function useUsageCompanies(month: string | null): UseQueryResult<UsageCompany[]> {
  return useQuery({
    queryKey: [...usageKey, 'companies', month],
    queryFn: async () => {
      const { data, error } = await getSupabaseBrowser().rpc('admin_usage_companies', month ? { p_month: month } : {})
      if (error) throw error
      return (data ?? []) as unknown as UsageCompany[]
    },
  })
}
