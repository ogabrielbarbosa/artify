'use client'

import {
  EMPTY_BUSINESS_PROFILE,
  type BusinessProfile,
  type BusinessProfilePatch,
} from '@repo/core/business-profile'
import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query'
import { apiFetch, type ApiError } from '../api'
import { getSupabaseBrowser } from '../supabase-browser'
import { useWorkspace } from '../workspace'

export const businessProfileKey = (companyId: string) => ['business-profile', companyId] as const

const COLUMNS =
  'what_you_do, market, offers, cta_kind, cta_detail, publish_platforms, tools, audience, pains, desires, pillars, tones, goals, always_do, never_do, stage, weekly_videos, current_situation, story, updated_at'

/** Perfil de negócio do workspace (PostgREST) + o nicho da company; sem linha → perfil vazio. */
export function useBusinessProfile(): UseQueryResult<BusinessProfile> {
  const { companyId, niche } = useWorkspace()
  return useQuery({
    queryKey: businessProfileKey(companyId),
    queryFn: async (): Promise<BusinessProfile> => {
      // RLS é teto, não filtro: o superadmin enxerga todas as companies.
      const { data, error } = await getSupabaseBrowser()
        .from('business_profile')
        .select(COLUMNS)
        .eq('company_id', companyId)
        .maybeSingle()
      if (error) throw error
      const row = (data ?? {}) as Partial<BusinessProfile>
      const profile = { ...EMPTY_BUSINESS_PROFILE }
      for (const key of Object.keys(EMPTY_BUSINESS_PROFILE) as (keyof BusinessProfile)[]) {
        if (key in row && row[key] !== undefined) Object.assign(profile, { [key]: row[key] })
      }
      return profile
    },
    // O nicho vem do workspace (`/v1/me`): fica fora do cache para acompanhar o `me` refeito.
    select: (profile) => ({ ...profile, niche }),
  })
}

/** `PATCH /v1/business-profile`: refaz o perfil e o `/v1/me` (o nicho mora na company). */
export function useUpdateBusinessProfile(): UseMutationResult<
  { business_profile: BusinessProfile },
  ApiError,
  BusinessProfilePatch
> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (json: BusinessProfilePatch) =>
      apiFetch<{ business_profile: BusinessProfile }>('/v1/business-profile', { method: 'PATCH', json, companyId }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: businessProfileKey(companyId) }),
        qc.invalidateQueries({ queryKey: ['me'] }),
      ])
    },
  })
}
