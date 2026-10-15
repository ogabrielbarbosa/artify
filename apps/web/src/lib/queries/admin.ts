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
