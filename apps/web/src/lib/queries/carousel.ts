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

// --- Imagens do card (render_carousel) ---

export type CardRenderRow = {
  id: string
  template: CarouselTemplate
  content_hash: string
  slide_count: number
  slide_paths: string[]
  warnings: { slide: number; code: string }[]
  created_at: string
}
export type RenderJobRow = { id: string; status: 'queued' | 'running' | 'succeeded' | 'failed'; progress: number; total: number | null; error: string | null; created_at: string }
export type CardRenderState = { render: CardRenderRow | null; job: RenderJobRow | null; manualCount: number; pdfPath: string | null }

/** Leitura pelo Supabase (JWT), escrita pela api, miniaturas por URL assinada do `card-media`. Injetável nos testes. */
export type RenderApi = {
  load(companyId: string, cardId: string): Promise<CardRenderState>
  signedUrl(path: string, download?: string): Promise<string | null>
  start(companyId: string, cardId: string, body: { template: CarouselTemplate; replace: boolean }): Promise<{ jobId: string }>
  /** Realtime de `carousel_render` e `job` da company; devolve o cancelamento. */
  subscribe?(companyId: string, onChange: () => void): () => void
}

const SIGNED_TTL = 600

export const renderApi: RenderApi = {
  async load(companyId, cardId) {
    const supabase = getSupabaseBrowser()
    const [render, job, media] = await Promise.all([
      supabase
        .from('carousel_render')
        .select('id, template, content_hash, slide_count, slide_paths, warnings, created_at')
        .eq('company_id', companyId)
        .eq('card_id', cardId)
        .maybeSingle(),
      supabase
        .from('job')
        .select('id, status, progress, total, error, created_at')
        .eq('company_id', companyId)
        .eq('card_id', cardId)
        .eq('kind', 'render_carousel')
        .order('created_at', { ascending: false })
        .limit(1),
      supabase.from('card_media').select('kind, path, render_id').eq('company_id', companyId).eq('card_id', cardId),
    ])
    for (const r of [render, job, media]) if (r.error) throw r.error
    const rows = (media.data ?? []) as { kind: string; path: string; render_id: string | null }[]
    const row = render.data as CardRenderRow | null
    return {
      render: row,
      job: ((job.data ?? [])[0] as RenderJobRow | undefined) ?? null,
      manualCount: rows.filter((m) => m.render_id === null && (m.kind === 'image' || m.kind === 'document')).length,
      pdfPath: rows.find((m) => m.kind === 'document' && row && m.render_id === row.id)?.path ?? null,
    }
  },
  async signedUrl(path, download) {
    const { data } = await getSupabaseBrowser()
      .storage.from('card-media')
      .createSignedUrl(path, SIGNED_TTL, download ? { download } : undefined)
    return data?.signedUrl ?? null
  },
  start: (companyId, cardId, body) =>
    apiFetch<{ jobId: string }>(`/v1/pipeline/${encodeURIComponent(cardId)}/render`, { method: 'POST', companyId, json: body }),
  subscribe(companyId, onChange) {
    const supabase = getSupabaseBrowser()
    const filter = `company_id=eq.${companyId}`
    const channel = supabase
      .channel(`render:${companyId}:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'carousel_render', filter }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'job', filter }, (p: { new: { kind?: string } }) => {
        if (p.new?.kind === 'render_carousel') onChange()
      })
      .subscribe()
    return () => void supabase.removeChannel(channel)
  },
}
