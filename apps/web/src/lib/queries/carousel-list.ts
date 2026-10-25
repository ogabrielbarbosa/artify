'use client'

import { deckStale, mergeDesign, parseDesign, type CarouselDesign } from '@repo/render/hash'
import { apiFetch } from '../api'
import type { CardStatus, PlatformName } from '../labels'
import { getSupabaseBrowser } from '../supabase-browser'
import { CLAUDE_ACTIVE_MS } from './carousel-deck'

/**
 * Tela Carrosséis: a lista e o "Novo carrossel". Leituras pelo Supabase (JWT, sempre
 * filtrando por `company_id`), escritas pela api. Injetável nos testes.
 */
export type RenderState = 'none' | 'fresh' | 'stale'
export type CarouselListRow = {
  id: string
  title: string
  platform: PlatformName
  format: 'carousel' | 'document'
  status: CardStatus
  slideCount: number
  render: RenderState
  thumbPath: string | null
  lastMcpAt: string | null
}
export type SourceCard = { id: string; title: string; platform: PlatformName; format: string; status: CardStatus }

/** Visual gravado → só as chaves válidas; inválido vira null. */
function designOrNull(v: unknown): Partial<CarouselDesign> | null {
  if (v === null || v === undefined) return null
  try {
    return parseDesign(v)
  } catch {
    return null
  }
}

/** Slides (com a foto, que entra no hash), CTA do card. */
function slidesOf(content: unknown): { slides: { title: string; body: string; photo_id: string | null }[]; cta: string | null } {
  const c = (content ?? {}) as { slides?: unknown; cta?: unknown }
  const raw = Array.isArray(c.slides) ? (c.slides as { title?: unknown; body?: unknown; photo_id?: unknown }[]) : []
  return {
    slides: raw.map((s) => ({ title: String(s?.title ?? ''), body: String(s?.body ?? ''), photo_id: typeof s?.photo_id === 'string' ? s.photo_id : null })),
    cta: typeof c.cta === 'string' ? c.cta : null,
  }
}

export type CarouselListApi = {
  list(companyId: string, f: { platform: PlatformName | null; statuses: CardStatus[] }): Promise<CarouselListRow[]>
  searchSources(companyId: string, query: string): Promise<SourceCard[]>
  thumbUrl(path: string): Promise<string | null>
  createBlank(companyId: string, a: { platform: PlatformName; title: string }): Promise<{ cardId: string }>
  createFrom(companyId: string, sourceCardId: string): Promise<{ cardId: string }>
}

const enc = encodeURIComponent

export const carouselListApi: CarouselListApi = {
  async list(companyId, f) {
    const supabase = getSupabaseBrowser()
    let q = supabase
      .from('pipeline_card')
      .select('id, title, platform, format, status, content, carousel_design, updated_at')
      .eq('company_id', companyId)
      .in('format', ['carousel', 'document'])
      .in('status', f.statuses)
      .order('updated_at', { ascending: false })
      .limit(100)
    if (f.platform) q = q.eq('platform', f.platform)
    const [cards, look] = await Promise.all([q, supabase.from('carousel_look').select('design').eq('company_id', companyId).maybeSingle()])
    if (cards.error) throw cards.error
    if (look.error) throw look.error
    const rows = cards.data ?? []
    const ids = rows.map((r) => r.id)
    const [renders, activity] = ids.length
      ? await Promise.all([
          supabase
            .from('carousel_render')
            .select('card_id, design, content_hash, slide_paths')
            .eq('company_id', companyId)
            .in('card_id', ids),
          supabase
            .from('card_activity')
            .select('card_id, created_at')
            .eq('company_id', companyId)
            .eq('origin', 'mcp')
            .in('card_id', ids)
            .gte('created_at', new Date(Date.now() - CLAUDE_ACTIVE_MS).toISOString()),
        ])
      : [{ data: [], error: null }, { data: [], error: null }]
    if (renders.error) throw renders.error
    if (activity.error) throw activity.error
    const renderBy = new Map((renders.data ?? []).map((r) => [r.card_id, r]))
    const lastMcp = new Map<string, string>()
    for (const a of activity.data ?? []) if (!lastMcp.has(a.card_id) || a.created_at > lastMcp.get(a.card_id)!) lastMcp.set(a.card_id, a.created_at)
    const brandDesign = designOrNull(look.data?.design)
    return rows.map((r) => {
      const { slides, cta } = slidesOf(r.content)
      const rr = renderBy.get(r.id)
      // Formato único: o visual efetivo (marca ← card) e as fotos entram no hash; render sem `design`, desatualizado.
      const design = mergeDesign(brandDesign, designOrNull(r.carousel_design))
      const render: RenderState = !rr
        ? 'none'
        : deckStale({ contentHash: rr.content_hash, renderDesign: rr.design, current: { design, slides, cta } })
          ? 'stale'
          : 'fresh'
      return {
        id: r.id,
        title: r.title,
        platform: r.platform,
        format: r.format as 'carousel' | 'document',
        status: r.status,
        slideCount: slides.length,
        render,
        thumbPath: rr?.slide_paths?.[0] ?? null,
        lastMcpAt: lastMcp.get(r.id) ?? null,
      }
    })
  },
  async searchSources(companyId, query) {
    let q = getSupabaseBrowser()
      .from('pipeline_card')
      .select('id, title, platform, format, status')
      .eq('company_id', companyId)
      .in('status', ['script', 'ready', 'published'])
      .order('updated_at', { ascending: false })
      .limit(20)
    if (query.trim()) q = q.ilike('title', `%${query.trim().replace(/[%_]/g, '')}%`)
    const { data, error } = await q
    if (error) throw error
    return (data ?? []) as SourceCard[]
  },
  async thumbUrl(path) {
    const { data } = await getSupabaseBrowser().storage.from('card-media').createSignedUrl(path, 600)
    return data?.signedUrl ?? null
  },
  async createBlank(companyId, a) {
    const { card } = await apiFetch<{ card: { id: string } }>('/v1/pipeline', {
      method: 'POST',
      companyId,
      json: { platform: a.platform, title: a.title, format: a.platform === 'linkedin' ? 'document' : 'carousel', status: 'script' },
    })
    return { cardId: card.id }
  },
  createFrom: (companyId, sourceCardId) =>
    apiFetch<{ cardId: string }>(`/v1/pipeline/${enc(sourceCardId)}/carousel-from`, { method: 'POST', companyId, json: {} }),
}
