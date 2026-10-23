'use client'

import type { Accent, Background, CarouselTemplate, FontKey } from '@repo/render/hash'
import { DEFAULT_STYLE, DEFAULT_TEMPLATE } from '@repo/render/hash'
import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query'
import { apiBlob, apiFetch } from '../api'
import { getSupabaseBrowser } from '../supabase-browser'
import { useWorkspace } from '../workspace'

/** E — visual do carrossel (Configurações) e imagens geradas do card. */
export type CarouselStyleValue = { default_template: CarouselTemplate; background: Background; accent: Accent; font: FontKey }
export const DEFAULT_CAROUSEL_STYLE: CarouselStyleValue = { default_template: DEFAULT_TEMPLATE, ...DEFAULT_STYLE }

export const carouselStyleKey = (companyId: string) => ['carousel-style', companyId] as const

/** Visual da company (sem linha = os padrões). */
export function useCarouselStyle(companyId: string): UseQueryResult<CarouselStyleValue> {
  return useQuery({
    queryKey: carouselStyleKey(companyId),
    queryFn: async () => {
      const { data, error } = await getSupabaseBrowser()
        .from('carousel_style')
        .select('default_template, background, accent, font')
        .eq('company_id', companyId)
        .maybeSingle()
      if (error) throw error
      return (data as CarouselStyleValue | null) ?? { ...DEFAULT_CAROUSEL_STYLE }
    },
    enabled: Boolean(companyId),
  })
}

export function useUpdateCarouselStyle(): UseMutationResult<{ style: CarouselStyleValue }, Error, Partial<CarouselStyleValue>> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch) => apiFetch<{ style: CarouselStyleValue }>('/v1/carousel-style', { method: 'PATCH', companyId, json: patch }),
    onSuccess: ({ style }) => qc.setQueryData(carouselStyleKey(companyId), style),
  })
}

/** Prévia JPEG de um slide de exemplo com o visual pedido (renderizada pela api). */
export async function fetchCarouselPreview(style: CarouselStyleValue, companyId: string): Promise<Blob> {
  const q = new URLSearchParams({ template: style.default_template, background: style.background, accent: style.accent, font: style.font })
  return apiBlob(`/v1/carousel-style/preview?${q}`, { companyId })
}
