'use client'

import {
  deckStale,
  mergeDesign,
  parseDesign,
  type CarouselDesign,
  DEFAULT_STYLE,
  parseTemplateOptions,
  SYSTEM_TEMPLATE_IDS,
  type Brand,
  type CarouselStyle,
  type CarouselTemplate,
  type ResolvedTemplate,
  type SlideWarning,
  type TemplateOptions,
} from '@repo/render/hash'
import { apiFetch } from '../api'
import { avatarUrl } from '../avatar'
import type { CardStatus, PlatformName } from '../labels'
import { getSupabaseBrowser } from '../supabase-browser'

/**
 * H — editor de carrossel: leituras pelo Supabase (JWT, sempre filtrando por
 * `company_id`), escritas pela api, Realtime da `card_activity`. Injetável nos testes.
 */
export type TemplateRow = {
  id: string
  name: string
  base: CarouselTemplate
  style: CarouselStyle
  options: TemplateOptions
  is_default: boolean
  system: boolean
  created_at?: string
  updated_at?: string
}
export type EditorSlide = { id: string; title: string; body: string }
export type EditorCard = {
  id: string
  title: string
  platform: PlatformName
  format: 'carousel' | 'document'
  status: CardStatus
  publishStatus: string
  templateId: string | null
  slides: EditorSlide[]
  cta: string | null
  caption: string | null
  /** Algum slide veio sem `id` (card gravado por código antigo): o editor pede para gravar os ids. */
  missingIds: boolean
}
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
export type SlideSaved = { slide: { id: string; position: number; title: string; body: string }; total: number; fit: SlideWarning[] }

export const SYSTEM_IDS = new Set(Object.values(SYSTEM_TEMPLATE_IDS))
export const CLAUDE_ACTIVE_MS = 60_000

function toTemplate(r: {
  id: string
  name: string
  base: string
  style: unknown
  options: unknown
  is_default: boolean
  company_id: string | null
  created_at?: string
  updated_at?: string
}): TemplateRow {
  let options: TemplateOptions = {}
  try {
    options = parseTemplateOptions(r.options)
  } catch {
    options = {}
  }
  return {
    id: r.id,
    name: r.name,
    base: r.base as CarouselTemplate,
    style: { ...DEFAULT_STYLE, ...(r.style as CarouselStyle) },
    options,
    is_default: r.is_default,
    system: r.company_id === null,
    ...(r.created_at ? { created_at: r.created_at } : {}),
    ...(r.updated_at ? { updated_at: r.updated_at } : {}),
  }
}

/** Template do card: o dele → o padrão da company → o Clássico do sistema (a mesma regra do core). */
export function resolveTemplate(templates: TemplateRow[], id: string | null): TemplateRow | undefined {
  return (
    (id ? templates.find((t) => t.id === id) : undefined) ??
    templates.find((t) => t.is_default) ??
    templates.find((t) => t.id === SYSTEM_TEMPLATE_IDS.classico)
  )
}
export const resolvedOf = (t: TemplateRow): ResolvedTemplate => ({ base: t.base, style: t.style, options: t.options })

/** Visual gravado → só as chaves válidas; inválido vira null. */
function designOrNull(v: unknown): Partial<CarouselDesign> | null {
  if (v === null || v === undefined) return null
  try {
    return parseDesign(v)
  } catch {
    return null
  }
}

/** Slides com a foto (`photo_id` entra no hash do formato único). */
function photoSlides(content: unknown, slides: EditorSlide[]): { title: string; body: string; photo_id: string | null }[] {
  const raw = (content as { slides?: { photo_id?: unknown }[] } | null)?.slides ?? []
  return slides.map((s, i) => ({ title: s.title, body: s.body, photo_id: typeof raw[i]?.photo_id === 'string' ? (raw[i]!.photo_id as string) : null }))
}

function slidesOf(content: unknown): { slides: EditorSlide[]; cta: string | null; caption: string | null; missingIds: boolean } {
  const c = (content ?? {}) as { slides?: unknown; cta?: unknown; caption?: unknown }
  const raw = Array.isArray(c.slides) ? (c.slides as { id?: unknown; title?: unknown; body?: unknown }[]) : []
  return {
    slides: raw.map((s, i) => ({ id: typeof s?.id === 'string' ? s.id : `tmp-${i}`, title: String(s?.title ?? ''), body: String(s?.body ?? '') })),
    cta: typeof c.cta === 'string' ? c.cta : null,
    caption: typeof c.caption === 'string' ? c.caption : null,
    missingIds: raw.some((s) => typeof s?.id !== 'string'),
  }
}

/** Foto da conta (bucket público) → PNG 192×192 recortado no centro, como o worker. */
async function avatarPng(path: string | null): Promise<Uint8Array | null> {
  const url = avatarUrl(path)
  if (!url || typeof createImageBitmap === 'undefined') return null
  try {
    const bmp = await createImageBitmap(await (await fetch(url)).blob())
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 192
    const side = Math.min(bmp.width, bmp.height)
    canvas.getContext('2d')!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 192, 192)
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null
  } catch {
    return null
  }
}

export type CarouselEditorApi = {
  list(companyId: string, f: { platform: PlatformName | null; statuses: CardStatus[] }): Promise<CarouselListRow[]>
  loadCard(companyId: string, cardId: string): Promise<EditorCard | null>
  loadTemplates(companyId: string): Promise<TemplateRow[]>
  loadActivity(companyId: string, cardId: string): Promise<ActivityRow[]>
  /** Realtime de `card_activity` do card; devolve o cancelamento. */
  subscribeActivity(companyId: string, cardId: string, onRow: (row: ActivityRow) => void): () => void
  loadBrand(companyId: string, platform: PlatformName): Promise<Brand>
  searchSources(companyId: string, query: string): Promise<SourceCard[]>
  thumbUrl(path: string): Promise<string | null>
  createBlank(companyId: string, a: { platform: PlatformName; title: string }): Promise<{ cardId: string }>
  createFrom(companyId: string, sourceCardId: string): Promise<{ cardId: string }>
  addSlide(companyId: string, cardId: string, body: { title?: string; body?: string; position?: number }): Promise<SlideSaved>
  /** `keepalive`: o envio sobrevive a sair da página (flush do rascunho no `pagehide`). */
  patchSlide(
    companyId: string,
    cardId: string,
    slideId: string,
    body: { title?: string; body?: string; position?: number },
    opts?: { keepalive?: boolean },
  ): Promise<SlideSaved>
  removeSlide(companyId: string, cardId: string, slideId: string): Promise<{ total: number }>
  patchCarousel(
    companyId: string,
    cardId: string,
    body: { cta?: string | null; caption?: string | null; order?: string[]; templateId?: string },
    opts?: { keepalive?: boolean },
  ): Promise<unknown>
  createTemplate(companyId: string, body: { name: string; base?: CarouselTemplate; style?: CarouselStyle; options?: TemplateOptions; fromTemplateId?: string }): Promise<{ template: TemplateRow }>
  updateTemplate(companyId: string, id: string, patch: Partial<{ name: string; base: CarouselTemplate; style: CarouselStyle; options: TemplateOptions }>): Promise<{ template: TemplateRow }>
  /** Quantos cards da company usam o template (antes de apagar). */
  countTemplateCards(companyId: string, id: string): Promise<number>
  deleteTemplate(companyId: string, id: string): Promise<{ cards: number }>
  setDefaultTemplate(companyId: string, id: string): Promise<void>
  /** Token da sessão agora (o editor guarda num ref para o flush do `pagehide`). */
  getToken(): Promise<string | null>
  /** Envio síncrono com `keepalive` e o token já resolvido: o `pagehide` não espera `await`. */
  sendNow(companyId: string, path: string, method: 'PATCH', body: unknown, token: string): void
}

const TEMPLATE_COLUMNS = 'id, name, base, style, options, is_default, company_id, created_at, updated_at'
const enc = encodeURIComponent

export const carouselEditorApi: CarouselEditorApi = {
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
        : deckStale({ contentHash: rr.content_hash, renderDesign: rr.design, current: { design, slides: photoSlides(r.content, slides), cta } })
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
  async loadCard(companyId, cardId) {
    const { data, error } = await getSupabaseBrowser()
      .from('pipeline_card')
      .select('id, title, platform, format, status, publish_status, content, carousel_template_id')
      .eq('company_id', companyId)
      .eq('id', cardId)
      .maybeSingle()
    if (error) throw error
    if (!data || (data.format !== 'carousel' && data.format !== 'document')) return null
    const { slides, cta, caption, missingIds } = slidesOf(data.content)
    return {
      id: data.id,
      title: data.title,
      platform: data.platform,
      format: data.format,
      status: data.status,
      publishStatus: data.publish_status,
      templateId: data.carousel_template_id,
      slides,
      cta,
      caption,
      missingIds,
    }
  },
  async loadTemplates(companyId) {
    const { data, error } = await getSupabaseBrowser()
      .from('carousel_template')
      .select(TEMPLATE_COLUMNS)
      .or(`company_id.is.null,company_id.eq.${companyId}`)
      .order('created_at')
    if (error) throw error
    const all = (data ?? []).map(toTemplate)
    return [...all.filter((t) => t.system), ...all.filter((t) => !t.system).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))]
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
  async loadBrand(companyId, platform) {
    const { data } = await getSupabaseBrowser()
      .from('account')
      .select('display_name, handle, avatar_path, is_verified')
      .eq('company_id', companyId)
      .eq('kind', 'own')
      .eq('platform', platform)
      .limit(1)
      .maybeSingle()
    return {
      displayName: data?.display_name?.trim() || data?.handle || 'Seu nome',
      handle: data?.handle ?? 'seu.perfil',
      avatarPng: await avatarPng(data?.avatar_path ?? null),
      isVerified: data?.is_verified ?? false,
    }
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
  addSlide: (companyId, cardId, body) => apiFetch(`/v1/pipeline/${enc(cardId)}/slides`, { method: 'POST', companyId, json: body }),
  patchSlide: (companyId, cardId, slideId, body, opts) =>
    apiFetch(`/v1/pipeline/${enc(cardId)}/slides/${enc(slideId)}`, { method: 'PATCH', companyId, json: body, ...(opts?.keepalive ? { keepalive: true } : {}) }),
  removeSlide: (companyId, cardId, slideId) =>
    apiFetch(`/v1/pipeline/${enc(cardId)}/slides/${enc(slideId)}`, { method: 'DELETE', companyId }),
  patchCarousel: (companyId, cardId, body, opts) =>
    apiFetch(`/v1/pipeline/${enc(cardId)}/carousel`, { method: 'PATCH', companyId, json: body, ...(opts?.keepalive ? { keepalive: true } : {}) }),
  createTemplate: (companyId, body) => apiFetch('/v1/carousel-templates', { method: 'POST', companyId, json: body }),
  updateTemplate: (companyId, id, patch) => apiFetch(`/v1/carousel-templates/${enc(id)}`, { method: 'PATCH', companyId, json: patch }),
  async countTemplateCards(companyId, id) {
    const { count, error } = await getSupabaseBrowser()
      .from('pipeline_card')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .eq('carousel_template_id', id)
    if (error) throw error
    return count ?? 0
  },
  deleteTemplate: (companyId, id) => apiFetch(`/v1/carousel-templates/${enc(id)}`, { method: 'DELETE', companyId }),
  setDefaultTemplate: async (companyId, id) => {
    await apiFetch(`/v1/carousel-templates/${enc(id)}/default`, { method: 'POST', companyId })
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
