'use client'

import { parseDesign, type Brand, type CarouselDesign, type SlideWarning } from '@repo/render/hash'
import { apiFetch } from '../api'
import { avatarUrl } from '../avatar'
import type { CardStatus, PlatformName } from '../labels'
import { getSupabaseBrowser } from '../supabase-browser'

/**
 * Editor do carrossel (formato único): leituras pelo Supabase (JWT, sempre filtrando por
 * `company_id`), escritas pela api. Injetável nos testes.
 */
export type ActivityRow = {
  id: number
  action: string
  slide_id: string | null
  fields: string[]
  origin: 'web' | 'mcp' | 'automation' | 'api'
  origin_detail: string | null
  created_by: string | null
  created_at: string
}
/** "Claude escrevendo agora" dura um minuto depois da última atividade do MCP. */
export const CLAUDE_ACTIVE_MS = 60_000

export type DeckSlide = { id: string; title: string; body: string; photo_id: string | null }
export type DeckCard = {
  id: string
  title: string
  platform: PlatformName
  format: 'carousel' | 'document'
  status: CardStatus
  publishStatus: string
  slides: DeckSlide[]
  cta: string | null
  caption: string | null
  /** Visual próprio do card (sobre o da marca); null = segue a marca. */
  override: Partial<CarouselDesign> | null
  /** Carrossel do Canva: edita no app de desktop. */
  canvas?: boolean
}
export type DeckPhoto = { id: string; url: string; width: number; height: number }
export type DeckSlideSaved = {
  slide: { id: string; position: number; title: string; body: string; photo_id?: string | null }
  total: number
  warnings: SlideWarning[]
}

export type DeckApi = {
  loadCard(companyId: string, cardId: string): Promise<DeckCard | null>
  loadBrandDesign(companyId: string): Promise<Partial<CarouselDesign> | null>
  /** Marca da conta própria (da rede, se dada); a foto vai por URL (`avatarUrl`). */
  loadBrand(companyId: string, platform?: PlatformName): Promise<Brand>
  /** Biblioteca de fotos da company, com URLs assinadas de 1 h. */
  loadPhotos(companyId: string): Promise<DeckPhoto[]>
  loadActivity(companyId: string, cardId: string): Promise<ActivityRow[]>
  subscribeActivity(companyId: string, cardId: string, onRow: (row: ActivityRow) => void): () => void
  saveSlide(cardId: string, slideId: string, patch: { title?: string; body?: string; photoId?: string | null }, opts?: { keepalive?: boolean }): Promise<DeckSlideSaved>
  saveMeta(cardId: string, meta: { cta?: string | null; caption?: string | null }, opts?: { keepalive?: boolean }): Promise<unknown>
  saveCardDesign(
    cardId: string,
    body: { patch?: Partial<CarouselDesign>; reset?: boolean; promote?: boolean },
    opts?: { keepalive?: boolean },
  ): Promise<unknown>
  saveBrandDesign(design: Partial<CarouselDesign>): Promise<unknown>
  /** Cria a linha, envia o JPEG na URL assinada e conclui. */
  uploadPhoto(file: Blob, width: number, height: number): Promise<{ id: string }>
  deletePhoto(id: string): Promise<void>
  /** Token já resolvido para o flush do `pagehide` (não dá para esperar `await getSession()`). */
  getToken(): Promise<string | null>
  /** Envio síncrono com `keepalive` e o token em mãos. */
  sendNow(companyId: string, path: string, method: 'PATCH', body: unknown, token: string): void
}

const PHOTO_URL_TTL = 3600
const enc = encodeURIComponent

/** Visual gravado → só as chaves válidas; inválido vira null (o editor segue com a marca). */
function designOf(v: unknown): Partial<CarouselDesign> | null {
  if (v === null || v === undefined) return null
  try {
    return parseDesign(v)
  } catch {
    return null
  }
}

function deckOf(content: unknown): { slides: DeckSlide[]; cta: string | null; caption: string | null } {
  const c = (content ?? {}) as { slides?: unknown; cta?: unknown; caption?: unknown }
  const raw = Array.isArray(c.slides) ? (c.slides as { id?: unknown; title?: unknown; body?: unknown; photo_id?: unknown }[]) : []
  return {
    slides: raw.map((s, i) => ({
      id: typeof s?.id === 'string' ? s.id : `tmp-${i}`,
      title: String(s?.title ?? ''),
      body: String(s?.body ?? ''),
      photo_id: typeof s?.photo_id === 'string' ? s.photo_id : null,
    })),
    cta: typeof c.cta === 'string' ? c.cta : null,
    caption: typeof c.caption === 'string' ? c.caption : null,
  }
}

export const deckApi: DeckApi = {
  async loadCard(companyId, cardId) {
    const { data, error } = await getSupabaseBrowser()
      .from('pipeline_card')
      .select('id, title, platform, format, status, publish_status, content, carousel_design, has_canvas:canvas->v')
      .eq('company_id', companyId)
      .eq('id', cardId)
      .maybeSingle()
    if (error) throw error
    if (!data || (data.format !== 'carousel' && data.format !== 'document')) return null
    return {
      id: data.id,
      title: data.title,
      platform: data.platform,
      format: data.format,
      status: data.status,
      publishStatus: data.publish_status,
      ...deckOf(data.content),
      override: designOf(data.carousel_design),
      canvas: data.has_canvas !== null && data.has_canvas !== undefined,
    }
  },
  async loadBrandDesign(companyId) {
    const { data, error } = await getSupabaseBrowser().from('carousel_look').select('design').eq('company_id', companyId).maybeSingle()
    if (error) throw error
    return designOf(data?.design)
  },
  async loadBrand(companyId, platform) {
    let q = getSupabaseBrowser()
      .from('account')
      .select('display_name, handle, avatar_path, is_verified')
      .eq('company_id', companyId)
      .eq('kind', 'own')
    if (platform) q = q.eq('platform', platform)
    const { data } = await q.limit(1).maybeSingle()
    const url = avatarUrl(data?.avatar_path ?? null)
    return {
      displayName: data?.display_name?.trim() || data?.handle || 'Seu nome',
      handle: data?.handle ?? 'seu.perfil',
      avatarPng: null,
      ...(url ? { avatarUrl: url } : {}),
      isVerified: data?.is_verified ?? false,
    }
  },
  async loadPhotos(companyId) {
    const supabase = getSupabaseBrowser()
    const { data, error } = await supabase
      .from('carousel_photo')
      .select('id, path, width, height')
      .eq('company_id', companyId)
      .eq('ready', true)
      .order('created_at', { ascending: false })
    if (error) throw error
    const rows = data ?? []
    if (!rows.length) return []
    const signed = await supabase.storage.from('carousel-photos').createSignedUrls(
      rows.map((r) => r.path),
      PHOTO_URL_TTL,
    )
    if (signed.error) throw signed.error
    const urlOf = new Map((signed.data ?? []).map((s) => [s.path, s.signedUrl]))
    return rows.flatMap((r) => {
      const url = urlOf.get(r.path)
      return url ? [{ id: r.id, url, width: r.width, height: r.height }] : []
    })
  },
  async loadActivity(companyId, cardId) {
    const { data, error } = await getSupabaseBrowser()
      .from('card_activity')
      .select('id, action, slide_id, fields, origin, origin_detail, created_by, created_at')
      .eq('company_id', companyId)
      .eq('card_id', cardId)
      .order('created_at', { ascending: false })
      .limit(50)
    if (error) throw error
    return (data ?? []) as ActivityRow[]
  },
  subscribeActivity(companyId, cardId, onRow) {
    const supabase = getSupabaseBrowser()
    const channel = supabase
      .channel(`card-activity:${cardId}:${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'card_activity', filter: `card_id=eq.${cardId}` },
        (p: { new: ActivityRow & { company_id?: string } }) => {
          if (!p.new.company_id || p.new.company_id === companyId) onRow(p.new)
        },
      )
      .subscribe()
    return () => void supabase.removeChannel(channel)
  },
  saveSlide: (cardId, slideId, patch, opts) =>
    apiFetch(`/v1/pipeline/${enc(cardId)}/slides/${enc(slideId)}`, { method: 'PATCH', json: patch, ...(opts?.keepalive ? { keepalive: true } : {}) }),
  saveMeta: (cardId, meta, opts) =>
    apiFetch(`/v1/pipeline/${enc(cardId)}/carousel`, { method: 'PATCH', json: meta, ...(opts?.keepalive ? { keepalive: true } : {}) }),
  saveCardDesign: (cardId, body, opts) =>
    apiFetch(`/v1/pipeline/${enc(cardId)}/carousel-design`, { method: 'PATCH', json: body, ...(opts?.keepalive ? { keepalive: true } : {}) }),
  saveBrandDesign: (design) => apiFetch('/v1/carousel-look', { method: 'PUT', json: { design } }),
  async uploadPhoto(file, width, height) {
    const { photoId, uploadUrl } = await apiFetch<{ photoId: string; uploadUrl: string }>('/v1/carousel-photos', {
      method: 'POST',
      json: { bytes: file.size, width, height },
    })
    const res = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': file.type || 'image/jpeg', 'x-upsert': 'false' },
      body: file,
    })
    if (!res.ok) throw new Error(`upload HTTP ${res.status}`)
    await apiFetch(`/v1/carousel-photos/${enc(photoId)}/complete`, { method: 'POST' })
    return { id: photoId }
  },
  async deletePhoto(id) {
    await apiFetch(`/v1/carousel-photos/${enc(id)}`, { method: 'DELETE' })
  },
  async getToken() {
    const { data } = await getSupabaseBrowser().auth.getSession()
    return data.session?.access_token ?? null
  },
  sendNow(companyId, path, method, body, token) {
    void fetch(`${process.env.NEXT_PUBLIC_API_URL}${path}`, {
      method,
      keepalive: true,
      headers: { authorization: `Bearer ${token}`, 'x-company-id': companyId, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => {})
  },
}
