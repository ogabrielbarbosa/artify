'use client'

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query'
import { ApiError, apiFetch } from '../api'
import { LABELS, type CardFormat, type CardSource, type CardStatus, type Origin, type OutlierTier } from '../labels'
import { getSupabaseBrowser } from '../supabase-browser'
import { useWorkspace } from '../workspace'

export const CARD_STATUSES: CardStatus[] = ['idea', 'script', 'ready', 'published']

/** Conteúdo do card (chaves snake_case, como no `content` jsonb e nas tools do MCP). */
export type ReelContent = {
  spoken_hook: string | null
  on_screen_hook: string | null
  beats: string[]
  cta: string | null
  recording_notes: string | null
}
export type CarouselSlide = { title: string; body: string }
export type CarouselContent = { slides: CarouselSlide[]; cta: string | null }
export type CardContent = ReelContent | CarouselContent

export type PipelineFilters = { format?: CardFormat; sourceType?: CardSource; origin?: Origin }

/** Card do quadro: a linha de `pipeline_card` com a fonte resolvida e o post publicado ligado. */
export type PipelineCardItem = {
  id: string
  title: string
  format: CardFormat
  status: CardStatus
  position: number
  source_type: CardSource
  origin: Origin
  origin_detail: string | null
  created_at: string
  updated_at: string
  source_post_id: string | null
  source_reddit_post_id: string | null
  published_post_id: string | null
  /** "Rival · @fulano", "Reddit · r/x", "Livre". */
  sourceLabel: string
  sourcePost: {
    id: string
    thumbnail_url: string | null
    outlier_tier: OutlierTier | null
    outlier_score: number | null
    handle: string | null
  } | null
  sourceReddit: { id: string; url: string | null; subreddit: string | null } | null
  publishedPost: {
    id: string
    views: number | null
    posted_at: string | null
    caption: string | null
    thumbnail_url: string | null
  } | null
}

export type PipelineCardFull = PipelineCardItem & { content: CardContent }

export type PipelineColumns = Record<CardStatus, PipelineCardItem[]>

/** Card como a api devolve (Drizzle, camelCase). */
export type ApiCard = {
  id: string
  title: string
  format: CardFormat
  status: CardStatus
  content: unknown
  publishedPostId: string | null
  createdAt: string
  updatedAt: string
}

export const pipelineKey = (companyId: string) => ['pipeline', companyId] as const
const boardKey = (companyId: string) => [...pipelineKey(companyId), 'board'] as const

const CARD_COLUMNS =
  'id, title, format, status, position, source_type, origin, origin_detail, created_at, updated_at, ' +
  'source_post_id, source_reddit_post_id, published_post_id, ' +
  'source_post:post_with_score!pipeline_card_company_id_source_post_id_fkey(id, thumbnail_url, outlier_tier, outlier_score, ' +
  'account:account!post_company_id_account_id_fkey(handle)), ' +
  'source_reddit:reddit_post!pipeline_card_company_id_source_reddit_post_id_fkey(id, url, ' +
  'subreddit:subreddit!reddit_post_company_id_subreddit_id_fkey(name)), ' +
  'published_post:post_with_score!pipeline_card_company_id_published_post_id_fkey(id, views, posted_at, caption, thumbnail_url)'

type CardRow = Omit<PipelineCardItem, 'sourceLabel' | 'sourcePost' | 'sourceReddit' | 'publishedPost' | 'position'> & {
  position: number | string
  content?: unknown
  source_post: {
    id: string
    thumbnail_url: string | null
    outlier_tier: OutlierTier | null
    outlier_score: number | string | null
    account: { handle: string } | null
  } | null
  source_reddit: { id: string; url: string | null; subreddit: { name: string } | null } | null
  published_post: PipelineCardItem['publishedPost']
}

/** Texto do selo de fonte: "Rival · @fulano", "Reddit · r/marketing", "Meu post", "Livre". */
export function sourceLabelOf(type: CardSource, handle: string | null, subreddit: string | null): string {
  const base = LABELS.cardSource[type]
  if ((type === 'rival' || type === 'reference') && handle) return `${base} · @${handle}`
  if (type === 'reddit' && subreddit) return `${base} · r/${subreddit}`
  return base
}

function toItem(row: CardRow): PipelineCardItem {
  const { source_post, source_reddit, published_post, position, ...rest } = row
  delete rest.content
  const handle = source_post?.account?.handle ?? null
  const subreddit = source_reddit?.subreddit?.name ?? null
  return {
    ...rest,
    position: Number(position),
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
    publishedPost: published_post ?? null,
  }
}

const text = (v: unknown): string | null => (typeof v === 'string' ? v : null)

/** `content` do banco no formato do card, com os defaults do core para chave ausente. */
export function normalizeContent(format: CardFormat, raw: unknown): CardContent {
  const c = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  if (format === 'carousel') {
    const slides = Array.isArray(c.slides) ? c.slides : []
    return {
      slides: slides.map((s) => {
        const o = s && typeof s === 'object' ? (s as Record<string, unknown>) : {}
        return { title: text(o.title) ?? '', body: text(o.body) ?? '' }
      }),
      cta: text(c.cta),
    }
  }
  return {
    spoken_hook: text(c.spoken_hook),
    on_screen_hook: text(c.on_screen_hook),
    beats: Array.isArray(c.beats) ? c.beats.filter((b): b is string => typeof b === 'string') : [],
    cta: text(c.cta),
    recording_notes: text(c.recording_notes),
  }
}

export function emptyContent(format: CardFormat): CardContent {
  return normalizeContent(format, {})
}

/** Há algo escrito no conteúdo (trocar o formato descartaria). */
export function hasContent(content: CardContent): boolean {
  if ('slides' in content) return content.slides.some((s) => s.title.trim() || s.body.trim()) || Boolean(content.cta?.trim())
  return (
    content.beats.some((b) => b.trim()) ||
    [content.spoken_hook, content.on_screen_hook, content.cta, content.recording_notes].some((v) => Boolean(v?.trim()))
  )
}

function emptyColumns(): PipelineColumns {
  return { idea: [], script: [], ready: [], published: [] }
}

async function fetchBoard(companyId: string, f: PipelineFilters): Promise<PipelineColumns> {
  let q = getSupabaseBrowser()
    .from('pipeline_card')
    .select(CARD_COLUMNS)
    // RLS é teto, não filtro: o superadmin enxerga todas as companies.
    .eq('company_id', companyId)
  if (f.format) q = q.eq('format', f.format)
  if (f.sourceType) q = q.eq('source_type', f.sourceType)
  if (f.origin) q = q.eq('origin', f.origin)
  const { data, error } = await q.order('position', { ascending: true }).order('created_at', { ascending: false })
  if (error) throw error
  const columns = emptyColumns()
  for (const row of (data ?? []) as unknown as CardRow[]) {
    const item = toItem(row)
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
    .select(`${CARD_COLUMNS}, content`)
    .eq('company_id', companyId)
    .eq('id', id)
    .limit(1)
  if (error) throw error
  const row = ((data ?? []) as unknown as CardRow[])[0]
  if (!row) return null
  return { ...toItem(row), content: normalizeContent(row.format, row.content) }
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
  format: 'reel' | 'carousel' | 'image'
  thumbnail_url: string | null
  /** Outro card já aponta para este post. */
  linkedCardId: string | null
}

/** Posts da conta `own` publicados depois de `since` (criação do card), mais recentes primeiro. */
export function usePublishablePosts(companyId: string, since: string, enabled: boolean): UseQueryResult<PublishablePost[]> {
  return useQuery({
    queryKey: [...pipelineKey(companyId), 'publishable', since],
    enabled: Boolean(companyId && since) && enabled,
    queryFn: async () => {
      const supabase = getSupabaseBrowser()
      const [posts, linked] = await Promise.all([
        supabase
          .from('post')
          .select('id, caption, posted_at, views, format, thumbnail_url, account:account!post_company_id_account_id_fkey!inner(kind)')
          .eq('company_id', companyId)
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
  title: string
  format: CardFormat
  status?: CardStatus
  content?: Record<string, unknown>
  sourcePostId?: string
  sourceRedditPostId?: string
}

/** `POST /v1/pipeline` → o card criado (entra no topo da coluna). */
export function useCreateCard(): UseMutationResult<ApiCard, ApiError, CreateCardInput> {
  const { companyId } = useWorkspace()
  const qc = useQueryClient()
  return useMutation<ApiCard, ApiError, CreateCardInput>({
    mutationFn: async (input) =>
      (await apiFetch<{ card: ApiCard }>('/v1/pipeline', { method: 'POST', json: { platform: 'instagram', ...input }, companyId })).card,
    onSettled: () => invalidateBoard(qc, companyId),
  })
}

export type CardPatch = {
  title?: string
  format?: CardFormat
  status?: CardStatus
  /** Merge raso no servidor. */
  content?: Record<string, unknown>
  publishedPostId?: string | null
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
