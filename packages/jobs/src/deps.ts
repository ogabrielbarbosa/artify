import type { Origin, Sql, TxSql } from '@repo/db'
import type { AI, LinkedInProfileSearch, Platforms, Post, RedditSource, TrendsSource } from '@repo/integrations'
import type { AvatarStore } from './avatars.js'
import type { CardMediaStore } from './card-media.js'
import type { ConnectionDeps } from './connections/complete.js'
import type { DocumentsPort } from './handlers/collect-knowledge.js'
import type { CanvasImageApplyResult, ImagesPort } from './handlers/canvas-image.js'
import type { QueueName } from './queues.js'

export type { QueueName }

export type JobOrigin = { origin: Origin; originDetail: string | null; createdBy: string | null }

/**
 * Envia para a fila. Com `tx`, o envio entra na transação crua do postgres.js
 * (commit ou rollback junto com o que mais foi gravado nela): é assim que
 * `enqueue*` grava a linha de `job` e o job do pg-boss atomicamente.
 */
export type Enqueue = (
  queue: QueueName,
  data: object,
  /** `startAfterSeconds`: adia o job (ex.: o `voice_guide` reagendado enquanto a coleta própria roda). */
  opts?: { tx?: TxSql; startAfterSeconds?: number },
) => Promise<void>

/**
 * `sql` é a conexão privilegiada (ignora a RLS): `packages/jobs` é o único
 * código que grava sem `withUser`. Crie com `createSql` do `@repo/db`; as
 * funções de store usam o drizzle acoplado a ela (`createServiceDb`).
 */
export type JobDeps = {
  /** Coletas pausadas (`COLLECTION_PAUSED`): as filas de coleta não rodam e as rotinas delas não são agendadas. */
  collectionPaused?: boolean
  sql: Sql
  /** Registro de adaptadores por rede; os handlers escolhem por `account.platform`. */
  platforms: Platforms
  reddit: RedditSource
  /** Tweets e GitHub Trending da pesquisa do dia. */
  trends: TrendsSource
  ai: AI
  /** Foto de perfil no Storage (bucket `avatars`); em produção, `createAvatarStore`. */
  avatars: AvatarStore
  enqueue: Enqueue
  now: () => Date
  tmpDir: string
  /** Teto do download de mídia (env `DOWNLOAD_MAX_BYTES` da api); padrão `DOWNLOAD_MAX_BYTES` de config.ts. */
  downloadMaxBytes?: number
  // D — conexão oficial e publicação
  /** Redes oficiais configuradas (OAuth + clientes); sem ele `publish_card` falha `not_configured` e as rotinas de D não sobem. */
  connections?: ConnectionDeps
  /** Mídia do card no Storage (bucket `card-media`); sem ele `publish_card` falha `not_configured`. */
  cardMedia?: CardMediaStore
  /** Fotos dos slides (bucket `carousel-photos`); sem ele o render sai sem as fotos (`photo_missing`). */
  carouselPhotos?: CardMediaStore
  /** LinkedIn só com o botão: busca do perfil por nome (Apify); sem ela, o job cai em "É um destes?". */
  linkedinSearch?: LinkedInProfileSearch
  /**
   * Liga o perfil achado como conta própria: o caso de uso `attachLinkedInProfile` do core, como quem
   * conectou (a api liga; o jobs não importa o core). Lança se o core recusar (ex.: `account_exists`).
   */
  attachLinkedInProfile?: (a: { companyId: string; userId: string; handle: string }) => Promise<void>
  /** Base de conhecimento: arquivos no bucket `knowledge-files`; sem ele `collect_knowledge` falha `not_configured`. */
  knowledgeFiles?: CardMediaStore
  /** Download e extração dos documentos (padrão: os reais); os testes injetam. */
  documents?: DocumentsPort
  // Canva com imagens
  /** Download de imagem pública (padrão: o real `downloadImage`); os testes injetam. A geração é `ai.generateImage`. */
  images?: ImagesPort
  /**
   * Liga a foto pronta ao espaço do Canva que esperava por ela (`pending`): o caso de uso do core, como quem
   * pediu (a api liga; o jobs não importa o core). Sem ele, `canvas_image` falha `not_configured`.
   */
  applyCanvasImage?: (a: {
    companyId: string
    userId: string
    cardId: string
    pageId: string
    elementId: string | null
    target: 'element' | 'background'
    pending: string
    photoId: string
  }) => Promise<CanvasImageApplyResult>
  /**
   * O pedido falhou de vez: tira o `pending` do espaço (só se ainda for o deste pedido), como quem pediu,
   * para o editor não ficar "buscando imagem…" para sempre. O caso de uso `clearCanvasImage` do core.
   */
  clearCanvasImage?: (a: { companyId: string; userId: string; cardId: string; pageId: string; pending: string }) => Promise<void>
  /** Espera entre consultas de status da publicação; nos testes, instantâneo. */
  sleep?: (ms: number) => Promise<void>
}

/** Payload de `analyze_post`. As URLs de mídia viajam só aqui, nunca no banco. */
export type AnalyzePostData = {
  postId: string
  companyId: string
  jobId: string | null
  media: Post['media']
  /** Reanálise: substitui a análise do mesmo `(post_id, model)` em vez de manter a que existe. */
  replace?: boolean
}
