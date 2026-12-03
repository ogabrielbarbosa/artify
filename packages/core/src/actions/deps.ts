import type { Origin, Platform, Sql } from '@repo/db'
import type { CarouselDesign } from '@repo/render/hash'
import type { RequestContext } from '../context.js'

/** Colunas de origem gravadas em tudo que a ação cria (linha de domínio e job). */
export type JobOrigin = { origin: Origin; originDetail: string | null; createdBy: string | null }

/**
 * O que o `core` precisa da fila. Implementado pelo `@repo/jobs` (conexão
 * privilegiada: linha de `job` + envio ao pg-boss numa transação) e ligado pelo
 * transporte (`apps/api`, `apps/mcp`); o `core` não importa `@repo/jobs`.
 */
export type JobsPort = {
  enqueueIngest(a: { companyId: string; accountId: string } & JobOrigin): Promise<{ jobId: string }>
  enqueueSync(a: { companyId: string; accountId: string } & JobOrigin): Promise<{ jobId: string }>
  enqueueAnalyzeUrl(a: { companyId: string; platform: Platform; url: string } & JobOrigin): Promise<{ jobId: string }>
  /** Cria o job `research_day` (pesquisa do dia da company). */
  enqueueResearch(a: { companyId: string } & JobOrigin): Promise<{ jobId: string }>
  /** Marca o post `pending` e cria o job `reanalyze_post` na mesma transação. */
  enqueueReanalyze(a: { companyId: string; postId: string } & JobOrigin): Promise<{ jobId: string }>
  /** Cria o job `sync_profile` (atualiza só o perfil da conta: bio, foto, seguidores). */
  enqueueSyncProfile(a: { companyId: string; accountId: string } & JobOrigin): Promise<{ jobId: string }>
  /** B — cria o job `voice_guide` (guia de voz forçado, "Gerar de novo"). */
  enqueueVoiceGuide(a: { companyId: string } & JobOrigin): Promise<{ jobId: string }>

  // D — conexão oficial e publicação (conexão privilegiada; o app_user não escreve nessas colunas)
  /** Revoga a conexão da rede e apaga o token (só `packages/jobs` escreve em `platform_connection`). */
  disconnectPlatform(a: { companyId: string; platform: Platform } & JobOrigin): Promise<{ disconnected: boolean }>
  /**
   * `none|scheduled|failed → publishing`, cria o job `publish_card` e envia. Estado errado → erro com
   * `name === 'PublishStateError'` (`reason`: `wrong_state` ou `unconfirmed`, este sem `force`).
   */
  requestPublish(a: { companyId: string; cardId: string; accountId: string; force: boolean } & JobOrigin): Promise<{ jobId: string }>
  /** `none|scheduled|failed → scheduled` com `auto_publish` e `planned_for`. */
  schedulePublish(a: { companyId: string; cardId: string; plannedFor: Date } & JobOrigin): Promise<void>
  /** `scheduled|failed → none`. */
  cancelPublish(a: { companyId: string; cardId: string }): Promise<void>

  // E — comentários e carrossel
  /** `collect_comments` da conta (um ativo por conta: já na fila → o mesmo `jobId`). */
  enqueueCollectComments(a: { companyId: string; accountId: string } & JobOrigin): Promise<{ jobId: string }>
  /** `render_carousel` do card (um ativo por card: já na fila → o mesmo `jobId`). */
  enqueueRenderCarousel(a: { companyId: string; cardId: string; design: CarouselDesign; replace: boolean } & JobOrigin): Promise<{ jobId: string }>

  // I — coletas
  /** Cancela o job (`queued|running` → `canceled`) e o que dele ainda está na fila; já fechado → `canceled: false`. */
  cancelJob(a: { jobId: string; canceledBy: string | null }): Promise<{ canceled: boolean }>

  // Base de conhecimento
  /** Cria o job `collect_knowledge` e liga ao item `processing` (`job_id`), numa transação. */
  enqueueCollectKnowledge(a: { companyId: string; itemId: string } & JobOrigin): Promise<{ jobId: string }>

  // LinkedIn só com o botão
  /** Enfileira `match_linkedin_profile` (acha o perfil da conexão sem conta). */
  enqueueMatchLinkedIn(a: { companyId: string; connectionId: string }): Promise<void>
  /** Liga a conexão da rede à conta própria (`profile_status = 'matched'`). */
  attachConnectionAccount(a: { companyId: string; platform: Platform; accountId: string }): Promise<void>

  // Canva com imagens
  /** Cria o job `canvas_image` (linha em `job` com `card_id`) que busca ou gera a imagem do espaço. */
  enqueueCanvasImage(a: CanvasImageRequest & JobOrigin): Promise<{ jobId: string }>
}

/** Proporções que a geração de imagem aceita. */
export type ImageAspect = '1:1' | '3:4' | '4:3' | '9:16' | '16:9'

/** Pedido de imagem para um espaço do Canva (`pending` é o id gravado no doc enquanto a imagem não chega). */
export type CanvasImageRequest = {
  companyId: string
  cardId: string
  pageId: string
  elementId: string | null
  target: 'element' | 'background'
  pending: string
  mode: 'url' | 'prompt'
  url?: string
  prompt?: string
  aspect: ImageAspect
}

/** Embedding da busca semântica (Gemini no transporte; ausente = `not_configured`). */
export type AiPort = { embed(text: string): Promise<number[]> }

/** Storage da mídia do card (service role, ligado pela api); ausente = ações de mídia dão `not_configured`. */
export type CardMediaPort = {
  createUploadUrl(path: string): Promise<{ url: string; token: string; expiresAt: Date }>
  stat(path: string): Promise<{ bytes: number; mime: string } | null>
  remove(paths: string[]): Promise<void>
}

/** Storage da base de conhecimento (bucket `knowledge-files`): o de mídia + a URL de leitura. */
export type KnowledgeFilesPort = CardMediaPort & { createDownloadUrl(path: string, ttlSeconds: number): Promise<string> }

/** `webUrl` (H): URL pública do app web, sem barra no fim (padrão `DEFAULT_WEB_URL`). */
export type ActionDeps = {
  sql: Sql
  jobs: JobsPort
  ai?: AiPort
  media?: CardMediaPort
  photos?: CardMediaPort
  webUrl?: string
  /** Base de conhecimento: sem ele, enviar PDF e abrir o arquivo respondem `not_configured`. */
  knowledgeFiles?: KnowledgeFilesPort
  /** Gerar imagem com IA está ligado (`GEMINI_MODEL_IMAGE`); sem ele, pedir imagem por `prompt` dá `not_configured`. */
  imageGeneration?: boolean
}

export type ActionErrorCode =
  | 'invalid_handle'
  | 'invalid_url'
  | 'account_exists'
  | 'own_exists'
  | 'unsupported_platform'
  | 'invalid_format'
  | 'not_found'
  | 'invalid_body'
  | 'missing_argument'
  | 'invalid_args'
  | 'invalid_content'
  | 'invalid_post'
  | 'conflict'
  | 'not_configured'
  | 'company_required'
  | 'forbidden'
  | 'rate_limited'
  | 'quota_exceeded'
  // D — conexão oficial e publicação
  | 'not_connected'
  | 'not_publishable'
  | 'account_mismatch'
  | 'own_account_required'
  // I — coletas
  | 'not_cancelable'
  // Canva
  | 'invalid_canvas'
  | 'not_canvas'
  | 'use_canvas'
  | 'already_exists'
  | 'canvas_not_exported'
  | 'stale_export'

/**
 * Erro de regra que o transporte traduz (HTTP: `invalid_*` e `company_required`
 * 400, `forbidden` 403, `*_exists`, `conflict` e `not_cancelable` 409, `not_found` 404,
 * `not_configured` 503, `rate_limited` e `quota_exceeded` 429). `detail` é opcional e diz o que corrigir (ex.: o
 * caminho do erro Zod em `invalid_content`); `data` leva dados estruturados
 * para quem corrige (ex.: `options` de `company_required` no MCP).
 */
export class ActionError extends Error {
  readonly code: ActionErrorCode
  readonly detail: string | undefined
  readonly data: Record<string, unknown> | undefined
  constructor(code: ActionErrorCode, detail?: string, data?: Record<string, unknown>) {
    super(detail ? `${code}: ${detail}` : code)
    this.name = 'ActionError'
    this.code = code
    this.detail = detail
    this.data = data
  }
}

/** H — URL pública do app web (`WEB_PUBLIC_URL`), para o link do editor de carrossel. */
export const DEFAULT_WEB_URL = 'http://localhost:3100'
export const webUrlOf = (deps: Pick<ActionDeps, 'webUrl'>): string => deps.webUrl ?? DEFAULT_WEB_URL

export const originOf = (ctx: RequestContext): JobOrigin => ({
  origin: ctx.origin,
  originDetail: ctx.originDetail,
  createdBy: ctx.userId,
})

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Id que não é uuid não existe: evita o erro de cast do Postgres. */
export const isUuid = (id: string) => UUID.test(id)

/** Violação de unique (23505), venha crua do postgres.js ou embrulhada pelo drizzle. */
export function isUniqueViolation(err: unknown): boolean {
  for (let e: unknown = err; e && typeof e === 'object'; e = (e as { cause?: unknown }).cause) {
    if ((e as { code?: unknown }).code === '23505') return true
  }
  return false
}

/** Nome da constraint de uma violação de unique (23505), crua ou embrulhada; `undefined` se não for uma. */
export function uniqueConstraintName(err: unknown): string | undefined {
  for (let e: unknown = err; e && typeof e === 'object'; e = (e as { cause?: unknown }).cause) {
    const o = e as { code?: unknown; constraint_name?: unknown; constraint?: unknown }
    if (o.code === '23505') {
      const name = o.constraint_name ?? o.constraint
      return typeof name === 'string' ? name : undefined
    }
  }
  return undefined
}
