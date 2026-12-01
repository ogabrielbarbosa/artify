'use client'

import { canvasHash, parseCanvas } from '@repo/render/canvas'

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query'
import { ApiError, apiFetch } from '../api'
import {
  LABELS,
  type CardFormat,
  type CardSource,
  type CardStatus,
  type Origin,
  type OutlierTier,
  type PlatformName,
  type PostFormat,
} from '../labels'
import type { PublishedPostResult } from '../pipeline'
import { getSupabaseBrowser } from '../supabase-browser'
import { useWorkspace } from '../workspace'

export const CARD_STATUSES: CardStatus[] = ['idea', 'script', 'ready', 'published']

/** Estado da publicação pela API oficial (`pipeline_card.publish_status`). */
export type PublishStatus = 'none' | 'scheduled' | 'publishing' | 'published' | 'failed'

/** Conteúdo do card (chaves snake_case, como no `content` jsonb e nas tools do MCP). */
export type ReelContent = {
  spoken_hook: string | null
  on_screen_hook: string | null
  beats: string[]
  cta: string | null
  recording_notes: string | null
  /** Legenda do post, pronta para colar. */
  caption: string | null
}
export type CarouselSlide = { title: string; body: string }
export type CarouselContent = { slides: CarouselSlide[]; cta: string | null; caption: string | null }
/** `text` do LinkedIn: o gancho abre o post, o corpo continua. */
export type TextContent = { hook: string | null; body: string | null; cta: string | null; hashtags: string[] }
export type ImageContent = TextContent & { image_brief: string | null }
export type DocumentContent = CarouselContent
export type CardContent = ReelContent | CarouselContent | TextContent | ImageContent | DocumentContent

/** `platform` vem da URL (`?rede=`); `null`/ausente = todas. */
export type PipelineFilters = {
  format?: CardFormat
  sourceType?: CardSource
  origin?: Origin
  platform?: PlatformName | null
  /** D: "Agendados" e "Com falha". */
  publishStatus?: 'scheduled' | 'failed'
}

/** Card irmão (mesmo `sibling_group_id`, outra rede): o que o chip mostra. */
export type Sibling = { id: string; title: string; platform: PlatformName; status: CardStatus }

/** Card do quadro: a linha de `pipeline_card` com a fonte resolvida e o post publicado ligado. */
export type PipelineCardItem = {
  id: string
  title: string
  format: CardFormat
  platform: PlatformName
  status: CardStatus
  position: number
  source_type: CardSource
  origin: Origin
  origin_detail: string | null
  created_at: string
  updated_at: string
  source_post_id: string | null
  source_reddit_post_id: string | null
  source_research_idea_id: string | null
  published_post_id: string | null
  /** Quando a pessoa pretende publicar (calendário); `null` fora dele. */
  planned_for: string | null
  sibling_group_id: string | null
  // D — publicação pela API oficial (só o worker muda).
  publish_status: PublishStatus
  auto_publish: boolean
  publish_error_code: string | null
  publish_error: string | null
  published_at: string | null
  published_url: string | null
  publish_job_id: string | null
  /** Os outros cards do mesmo grupo (adaptações em outras redes). */
  siblings: Sibling[]
  /** "Inspiração · @fulano", "Reddit · r/x", "Livre". */
  sourceLabel: string
  sourcePost: {
    id: string
    thumbnail_url: string | null
    outlier_tier: OutlierTier | null
    outlier_score: number | null
    handle: string | null
  } | null
  sourceReddit: { id: string; url: string | null; subreddit: string | null } | null
  /** Post publicado ligado (`post_with_score`), com o que o resultado do card mostra. */
  publishedPost: PublishedPostResult | null
  /** Carrossel do Canva (editado no app de desktop), não no editor do site. */
  has_canvas: boolean
}

/** Estado do carrossel do Canva no painel do card: páginas e se as imagens são do doc atual. */
export type CanvasSummary = { pages: number; state: 'fresh' | 'stale' | 'none' }

export type PipelineCardFull = PipelineCardItem & {
  content: CardContent
  /** Pesquisa do card (fatos, fontes, ângulo); `''` quando vazia. */
  research: string
  /** Card de que este é variação. */
  parentCard: { id: string; title: string } | null
  /** Quantas variações saíram deste card. */
  childrenCount: number
  canvas: CanvasSummary | null
}

export type PipelineColumns = Record<CardStatus, PipelineCardItem[]>

/** Card como a api devolve (Drizzle, camelCase). */
export type ApiCard = {
  id: string
  title: string
  format: CardFormat
  platform: PlatformName
  status: CardStatus
  content: unknown
  research: string
  parentCardId: string | null
  publishedPostId: string | null
  createdAt: string
  updatedAt: string
}

export const pipelineKey = (companyId: string) => ['pipeline', companyId] as const
const boardKey = (companyId: string) => [...pipelineKey(companyId), 'board'] as const

const CARD_COLUMNS =
  'id, title, format, platform, sibling_group_id, status, position, source_type, origin, origin_detail, created_at, updated_at, ' +
  'source_post_id, source_reddit_post_id, source_research_idea_id, published_post_id, planned_for, ' +
  'publish_status, auto_publish, publish_error_code, publish_error, published_at, published_url, publish_job_id, has_canvas:canvas->v, ' +
  'source_post:post_with_score!pipeline_card_company_id_source_post_id_fkey(id, thumbnail_url, outlier_tier, outlier_score, ' +
  'account:account!post_company_id_account_id_fkey(handle)), ' +
  'source_reddit:reddit_post!pipeline_card_company_id_source_reddit_post_id_fkey(id, url, ' +
  'subreddit:subreddit!reddit_post_company_id_subreddit_id_fkey(name)), ' +
  'published_post:post_with_score!pipeline_card_company_id_published_post_id_fkey(id, platform, score_metric, views, likes, comments, ' +
  'shares, outlier_score, outlier_tier, posted_at, url, caption, thumbnail_url)'

type CardRow = Omit<PipelineCardItem, 'sourceLabel' | 'sourcePost' | 'sourceReddit' | 'publishedPost' | 'position' | 'siblings'> & {
  position: number | string
  content?: unknown
  research?: string
  parent_card_id?: string | null
  canvas?: unknown
  canvas_export?: { hash?: string } | null
  has_canvas: unknown
  source_post: {
    id: string
    thumbnail_url: string | null
    outlier_tier: OutlierTier | null
    outlier_score: number | string | null
    account: { handle: string } | null
  } | null
  source_reddit: { id: string; url: string | null; subreddit: { name: string } | null } | null
  published_post: (Omit<PublishedPostResult, 'outlier_score'> & { outlier_score: number | string | null }) | null
}

/** Texto do selo de fonte: "Inspiração · @fulano", "Reddit · r/marketing", "Meu post", "Livre". */
export function sourceLabelOf(type: CardSource, handle: string | null, subreddit: string | null): string {
  const base = LABELS.cardSource[type]
  if ((type === 'rival' || type === 'reference') && handle) return `${base} · @${handle}`
  if (type === 'reddit' && subreddit) return `${base} · r/${subreddit}`
  return base
}

function toItem(row: CardRow, siblings: Sibling[] = []): PipelineCardItem {
  const { source_post, source_reddit, published_post, position, ...rest } = row
  delete rest.content
  delete rest.research
  delete rest.parent_card_id
  delete rest.canvas
  delete rest.canvas_export
  const handle = source_post?.account?.handle ?? null
  const subreddit = source_reddit?.subreddit?.name ?? null
  return {
    ...rest,
    position: Number(position),
    siblings,
    has_canvas: row.has_canvas !== null && row.has_canvas !== undefined,
    sourceLabel: sourceLabelOf(row.source_type, handle, subreddit),
    sourcePost: source_post
      ? {
          id: source_post.id,
          thumbnail_url: source_post.thumbnail_url,
          outlier_tier: source_post.outlier_tier,
          // numeric do Postgres pode vir como texto.
          outlier_score: source_post.outlier_score === null ? null : Number(source_post.outlier_score),
          handle,
        }
      : null,
    sourceReddit: source_reddit ? { id: source_reddit.id, url: source_reddit.url, subreddit } : null,
    publishedPost: published_post
      ? {
          ...published_post,
          // numeric do Postgres pode vir como texto.
          outlier_score: published_post.outlier_score === null ? null : Number(published_post.outlier_score),
        }
      : null,
  }
}

const text = (v: unknown): string | null => (typeof v === 'string' ? v : null)

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

function slidesOf(c: Record<string, unknown>): CarouselSlide[] {
  const slides = Array.isArray(c.slides) ? c.slides : []
  return slides.map((s) => {
    const o = s && typeof s === 'object' ? (s as Record<string, unknown>) : {}
    return { title: text(o.title) ?? '', body: text(o.body) ?? '' }
  })
}

/** `content` do banco no formato do card, com os defaults do core para chave ausente. */
export function normalizeContent(format: CardFormat, raw: unknown): CardContent {
  const c = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  if (format === 'carousel' || format === 'document') return { slides: slidesOf(c), cta: text(c.cta), caption: text(c.caption) }
  if (format === 'text' || format === 'image') {
    const base = { hook: text(c.hook), body: text(c.body), cta: text(c.cta), hashtags: strings(c.hashtags) }
    return format === 'image' ? { ...base, image_brief: text(c.image_brief) } : base
  }
  // reel e video
  return {
    spoken_hook: text(c.spoken_hook),
    on_screen_hook: text(c.on_screen_hook),
    beats: strings(c.beats),
    cta: text(c.cta),
    recording_notes: text(c.recording_notes),
    caption: text(c.caption),
  }
}

export function emptyContent(format: CardFormat): CardContent {
  return normalizeContent(format, {})
}

const filled = (v: unknown): boolean => {
  if (typeof v === 'string') return v.trim() !== ''
  if (Array.isArray(v)) return v.some(filled)
  if (v && typeof v === 'object') return Object.values(v).some(filled)
  return false
}

/** Há algo escrito no conteúdo (trocar o formato descartaria). */
export function hasContent(content: CardContent): boolean {
  return filled(content)
}

function emptyColumns(): PipelineColumns {
  return { idea: [], script: [], ready: [], published: [] }
}

type SiblingRow = Sibling & { sibling_group_id: string }

function groupSiblings(rows: SiblingRow[]): Map<string, SiblingRow[]> {
  const byGroup = new Map<string, SiblingRow[]>()
  for (const r of rows) byGroup.set(r.sibling_group_id, [...(byGroup.get(r.sibling_group_id) ?? []), r])
  return byGroup
}

const siblingsOf = (byGroup: Map<string, SiblingRow[]>, row: { id: string; sibling_group_id: string | null }): Sibling[] =>
  (row.sibling_group_id ? (byGroup.get(row.sibling_group_id) ?? []) : [])
    .filter((r) => r.id !== row.id)
    .map(({ id, title, platform, status }) => ({ id, title, platform, status }))

async function fetchBoard(companyId: string, f: PipelineFilters): Promise<PipelineColumns> {
  let q = getSupabaseBrowser()
    .from('pipeline_card')
    .select(CARD_COLUMNS)
    // RLS é teto, não filtro: o superadmin enxerga todas as companies.
    .eq('company_id', companyId)
  if (f.format) q = q.eq('format', f.format)
  // Perfis de inspiração: acompanhados (`rival`) e só analisados (`reference`) são uma fonte só.
  if (f.sourceType === 'rival' || f.sourceType === 'reference') q = q.in('source_type', ['rival', 'reference'])
  else if (f.sourceType) q = q.eq('source_type', f.sourceType)
  if (f.origin) q = q.eq('origin', f.origin)
  if (f.platform) q = q.eq('platform', f.platform)
  if (f.publishStatus) q = q.eq('publish_status', f.publishStatus)
  const [cards, groups] = await Promise.all([
    q.order('position', { ascending: true }).order('created_at', { ascending: false }),
    // Irmãos de qualquer rede (o filtro de rede esconde o card, não o chip).
    getSupabaseBrowser()
      .from('pipeline_card')
      .select('id, title, platform, status, sibling_group_id')
      .eq('company_id', companyId)
      .not('sibling_group_id', 'is', null),
  ])
  if (cards.error) throw cards.error
  if (groups.error) throw groups.error
  const byGroup = groupSiblings((groups.data ?? []) as unknown as SiblingRow[])
  const columns = emptyColumns()
  for (const row of (cards.data ?? []) as unknown as CardRow[]) {
    const item = toItem(row, siblingsOf(byGroup, row))
    columns[item.status].push(item)
  }
  return columns
}

/**
 * Quadro da pipeline em colunas, cada uma por `position`. Não há Realtime em `pipeline_card`:
 * recarrega ao focar a janela e depois de cada mutação.
 */
export function usePipeline(companyId: string, f: PipelineFilters): UseQueryResult<PipelineColumns> {
  return useQuery({
    queryKey: [...boardKey(companyId), f],
    queryFn: () => fetchBoard(companyId, f),
    enabled: Boolean(companyId),
    refetchOnWindowFocus: true,
  })
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function fetchCard(companyId: string, id: string): Promise<PipelineCardFull | null> {
  const { data, error } = await getSupabaseBrowser()
    .from('pipeline_card')
    .select(`${CARD_COLUMNS}, content, research, parent_card_id, canvas, canvas_export`)
    .eq('company_id', companyId)
    .eq('id', id)
    .limit(1)
  if (error) throw error
  const row = ((data ?? []) as unknown as CardRow[])[0]
  if (!row) return null
  let siblings: Sibling[] = []
  if (row.sibling_group_id) {
    const group = await getSupabaseBrowser()
      .from('pipeline_card')
      .select('id, title, platform, status, sibling_group_id')
      .eq('company_id', companyId)
      .eq('sibling_group_id', row.sibling_group_id)
    if (group.error) throw group.error
    siblings = siblingsOf(groupSiblings((group.data ?? []) as unknown as SiblingRow[]), row)
  }
  const supabase = getSupabaseBrowser()
  const [parent, children] = await Promise.all([
    row.parent_card_id
      ? supabase.from('pipeline_card').select('id, title').eq('company_id', companyId).eq('id', row.parent_card_id).limit(1)
      : null,
    supabase.from('pipeline_card').select('id').eq('company_id', companyId).eq('parent_card_id', row.id),
  ])
  if (parent?.error) throw parent.error
  if (children.error) throw children.error
  const parentRow = ((parent?.data ?? []) as { id: string; title: string }[])[0]
  return {
    ...toItem(row, siblings),
    content: normalizeContent(row.format, row.content),
    research: row.research ?? '',
    parentCard: parentRow ? { id: parentRow.id, title: parentRow.title } : null,
    childrenCount: (children.data ?? []).length,
    canvas: canvasSummaryOf(row.canvas, row.canvas_export ?? null),
  }
}

/** Páginas e estado das imagens do Canva (o mesmo hash que o core usa para travar a publicação). */
export function canvasSummaryOf(canvas: unknown, exp: { hash?: string } | null): CanvasSummary | null {
  if (!canvas) return null
  try {
    const doc = parseCanvas(canvas)
    return { pages: doc.pages.length, state: !exp?.hash ? 'none' : exp.hash === canvasHash(doc) ? 'fresh' : 'stale' }
  } catch {
    return { pages: 0, state: 'stale' }
  }
}

/** Um card com o conteúdo; `null` quando não existe (ou é de outra company). */
export function useCard(companyId: string, id: string): UseQueryResult<PipelineCardFull | null> {
  return useQuery({
    queryKey: [...pipelineKey(companyId), 'card', id],
    // Id que não é UUID nem chega ao banco (daria erro de sintaxe em vez de "não existe").
    queryFn: () => (UUID.test(id) ? fetchCard(companyId, id) : null),
    enabled: Boolean(companyId && id),
    // Cada abertura do editor lê o card de novo (sem cache entre aberturas: um `updated_at` velho
    // daria conflito no primeiro salvamento); aberto, o rascunho é do editor e não é sobrescrito.
    staleTime: 0,
    gcTime: 0,
  })
}

/** Post da minha conta que pode ser ligado ao card ("Post publicado"). */
export type PublishablePost = {
  id: string
  caption: string | null
  posted_at: string | null
  views: number | null
  format: PostFormat
  thumbnail_url: string | null
  /** Outro card já aponta para este post. */
  linkedCardId: string | null
}

/** Posts da conta `own` da rede do card publicados depois de `since` (criação do card), mais recentes primeiro. */
export function usePublishablePosts(
  companyId: string,
  since: string,
  platform: PlatformName,
  enabled: boolean,
): UseQueryResult<PublishablePost[]> {
  return useQuery({
    queryKey: [...pipelineKey(companyId), 'publishable', platform, since],
    enabled: Boolean(companyId && since) && enabled,
    queryFn: async () => {
      const supabase = getSupabaseBrowser()
      const [posts, linked] = await Promise.all([
        supabase
          .from('post')
          .select('id, caption, posted_at, views, format, thumbnail_url, account:account!post_company_id_account_id_fkey!inner(kind)')
          .eq('company_id', companyId)
          .eq('platform', platform)
          .eq('account.kind', 'own')
          .gt('posted_at', since)
          .order('posted_at', { ascending: false })
          .limit(50),
        supabase
          .from('pipeline_card')
          .select('id, published_post_id')
          .eq('company_id', companyId)
          .not('published_post_id', 'is', null),
      ])
      if (posts.error) throw posts.error
      if (linked.error) throw linked.error
      const byPost = new Map(
        ((linked.data ?? []) as { id: string; published_post_id: string }[]).map((c) => [c.published_post_id, c.id]),
      )
      return ((posts.data ?? []) as unknown as Omit<PublishablePost, 'linkedCardId'>[]).map((p) => ({
        id: p.id,
        caption: p.caption,
        posted_at: p.posted_at,
        views: p.views,
        format: p.format,
        thumbnail_url: p.thumbnail_url,
        linkedCardId: byPost.get(p.id) ?? null,
      }))
    },
  })
}

function invalidateBoard(qc: QueryClient, companyId: string) {
  return qc.invalidateQueries({ queryKey: boardKey(companyId) })
}

export type CreateCardInput = {
  platform: PlatformName
  title: string
  format: CardFormat
  status?: CardStatus
  content?: Record<string, unknown>
  research?: string
  sourcePostId?: string
  sourceRedditPostId?: string
}

/** `POST /v1/pipeline` → o card criado (entra no topo da coluna). */
export function useCreateCard(): UseMutationResult<ApiCard, ApiError, CreateCardInput> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation<ApiCard, ApiError, CreateCardInput>({
    mutationFn: async (input) =>
      (await apiFetch<{ card: ApiCard }>('/v1/pipeline', { method: 'POST', json: input, companyId })).card,
    onSettled: () => invalidateBoard(qc, companyId),
  })
}

export type CardPatch = {
  title?: string
  format?: CardFormat
  status?: CardStatus
  /** Merge raso no servidor. */
  content?: Record<string, unknown>
  /** Substitui a pesquisa inteira. */
  research?: string
  publishedPostId?: string | null
  /** Data planejada (ISO 8601 com fuso); `null` tira do calendário. */
  plannedFor?: string | null
  /** `updated_at` que o editor conhece; diferente do atual → 409 `conflict`. */
  expectedUpdatedAt?: string
}

/** `PATCH /v1/pipeline/:id` → o card salvo; `conflict` (409), `invalid_content`/`invalid_post` (400) viram ApiError. */
export function useUpdateCard(): UseMutationResult<ApiCard, ApiError, { id: string; patch: CardPatch }> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation<ApiCard, ApiError, { id: string; patch: CardPatch }>({
    mutationFn: async ({ id, patch }) =>
      (
        await apiFetch<{ card: ApiCard }>(`/v1/pipeline/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          json: patch,
          companyId,
        })
      ).card,
    onSuccess: async (_card, { patch }) => {
      await invalidateBoard(qc, companyId)
      if (patch.publishedPostId !== undefined) {
        await qc.invalidateQueries({ queryKey: [...pipelineKey(companyId), 'publishable'] })
      }
    },
  })
}

export type MoveInput = {
  id: string
  status: CardStatus
  /** Card logo acima, na coluna de destino. */
  beforeCardId: string | null
  /** Card logo abaixo, na coluna de destino. */
  afterCardId: string | null
}

/** Tira o card de onde está e põe na coluna `status`, entre os vizinhos (sem vizinhos: topo). */
export function applyMove(columns: PipelineColumns, m: MoveInput): PipelineColumns {
  let moving: PipelineCardItem | undefined
  const next = emptyColumns()
  for (const s of CARD_STATUSES) {
    next[s] = columns[s].filter((c) => {
      if (c.id !== m.id) return true
      moving = c
      return false
    })
  }
  if (!moving) return columns
  const target = next[m.status]
  let index = 0
  const before = m.beforeCardId ? target.findIndex((c) => c.id === m.beforeCardId) : -1
  const after = m.afterCardId ? target.findIndex((c) => c.id === m.afterCardId) : -1
  if (before >= 0) index = before + 1
  else if (after >= 0) index = after
  target.splice(index, 0, { ...moving, status: m.status })
  return next
}

type MoveContext = { snapshots: [readonly unknown[], PipelineColumns | undefined][] }

/**
 * `POST /v1/pipeline/:id/move`. Otimista: todas as versões do quadro em cache (uma por filtro)
 * já mostram o card no lugar novo; em erro voltam ao que eram.
 */
export function useMoveCard(): UseMutationResult<ApiCard, ApiError, MoveInput, MoveContext> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation<ApiCard, ApiError, MoveInput, MoveContext>({
    mutationFn: async ({ id, status, beforeCardId, afterCardId }) =>
      (
        await apiFetch<{ card: ApiCard }>(`/v1/pipeline/${encodeURIComponent(id)}/move`, {
          method: 'POST',
          json: { status, beforeCardId, afterCardId },
          companyId,
        })
      ).card,
    onMutate: async (m) => {
      await qc.cancelQueries({ queryKey: boardKey(companyId) })
      const snapshots = qc.getQueriesData<PipelineColumns>({ queryKey: boardKey(companyId) })
      for (const [key, data] of snapshots) if (data) qc.setQueryData(key, applyMove(data, m))
      return { snapshots }
    },
    onError: (_err, _m, ctx) => {
      for (const [key, data] of ctx?.snapshots ?? []) qc.setQueryData(key, data)
    },
    onSettled: () => invalidateBoard(qc, companyId),
  })
}

/** `DELETE /v1/pipeline/:id`. */
export function useDeleteCard(): UseMutationResult<void, ApiError, { id: string }> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation<void, ApiError, { id: string }>({
    mutationFn: ({ id }) => apiFetch<void>(`/v1/pipeline/${encodeURIComponent(id)}`, { method: 'DELETE', companyId }),
    onSettled: async (_r, _e, { id }) => {
      qc.removeQueries({ queryKey: [...pipelineKey(companyId), 'card', id] })
      await invalidateBoard(qc, companyId)
    },
  })
}

/** `POST /v1/pipeline/:id/adapt` → o card irmão criado (em `idea`, com o título e as notas do original). */
export function useAdaptCard(): UseMutationResult<ApiCard, ApiError, { id: string; platform: PlatformName; format: CardFormat }> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation<ApiCard, ApiError, { id: string; platform: PlatformName; format: CardFormat }>({
    mutationFn: async ({ id, platform, format }) =>
      (
        await apiFetch<{ card: ApiCard }>(`/v1/pipeline/${encodeURIComponent(id)}/adapt`, {
          method: 'POST',
          json: { platform, format },
          companyId,
        })
      ).card,
    onSettled: () => invalidateBoard(qc, companyId),
  })
}

// B — cota da semana (`public.week_quota`) ---------------------------------------------------

export type WeekQuota = { week_start: string; week_end: string; target: number | null; planned: number; published: number }

export const weekQuotaKey = (companyId: string) => ['week-quota', companyId] as const

/** Meta, agendados e publicados da semana (seg–dom, São Paulo), a mesma função do `get_workspace`. */
export function useWeekQuota(companyId: string): UseQueryResult<WeekQuota | null> {
  return useQuery({
    queryKey: weekQuotaKey(companyId),
    queryFn: async () => {
      const { data, error } = await getSupabaseBrowser().rpc('week_quota', { p_company: companyId })
      if (error) throw error
      return ((data ?? []) as WeekQuota[])[0] ?? null
    },
    enabled: Boolean(companyId),
  })
}
