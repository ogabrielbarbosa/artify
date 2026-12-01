import type { Platform } from '@repo/db'
import { canvasHash, parseCanvas } from '@repo/render/canvas'
import { checkPublishable, composePublishText, type MediaKind, type PublishPlatform } from '@repo/db/publishing'
import { OfficialApiError } from '@repo/integrations'
import { PUBLISH_LEASE_SECONDS } from '../config.js'
import { getConnectionToken, reportConnectionFailure, safeErrorText, type ConnectionToken } from '../connections/store.js'
import type { JobDeps } from '../deps.js'
import { failJob, finishJob, markJobRunning } from '../store/jobs.js'
import { publishInstagram } from './instagram.js'
import { publishLinkedIn } from './linkedin.js'
import { markPublishFailed, type PublishCardData, type PublishErrorCode } from './transitions.js'

/** Falha definitiva (sem retry): o card vira `failed` com o código. Qualquer outro erro é transitório. */
/** Carrossel do Canva: as imagens em `card_media` são do doc atual (hash da última exportação). */
function canvasFresh(canvas: unknown, exp: { hash?: string } | null): boolean {
  if (!exp?.hash) return false
  try {
    return exp.hash === canvasHash(parseCanvas(canvas))
  } catch {
    return false
  }
}

export class PublishFailure extends Error {
  readonly code: PublishErrorCode
  constructor(code: PublishErrorCode, message: string) {
    super(message)
    this.name = 'PublishFailure'
    this.code = code
  }
}

export type CardForPublish = {
  id: string
  companyId: string
  platform: Platform
  format: string
  title: string
  content: Record<string, unknown>
  externalContainerId: string | null
  publishedExternalId: string | null
  state: Record<string, unknown>
}
export type MediaForPublish = {
  id: string
  kind: MediaKind
  mime: string
  bytes: number
  path: string
  durationSeconds: number | null
  width: number | null
  height: number | null
}
export type PublisherCtx = {
  deps: JobDeps
  jobId: string
  card: CardForPublish
  media: MediaForPublish[]
  account: { id: string; handle: string }
  token: ConnectionToken
  /** Texto composto (antes de qualquer escape da rede). */
  text: string
  /** Grava checkpoints numa transação própria (merge no `publish_state`) e, se dado, as colunas. */
  saveState(patch: Record<string, unknown>, cols?: { externalContainerId?: string | null; publishedExternalId?: string }): Promise<void>
  renewLease(): Promise<void>
  sleep(ms: number): Promise<void>
}
export type PublishResult = { externalId: string; url: string | null; postId: string | null }

const json = (v: unknown): Record<string, unknown> =>
  typeof v === 'string' ? (JSON.parse(v) as Record<string, unknown>) : ((v as Record<string, unknown>) ?? {})

/** Espaços normalizados (para comparar legenda/texto). */
export const normalizeText = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()

/** Erro da rede → falha definitiva, ou `null` se é transitório (retry do pg-boss). */
function definitiveOf(err: OfficialApiError): PublishFailure | null {
  const msg = err.userMessage ?? err.message
  if (err.kind === 'rate_limited') {
    return err.subcode === '2207042'
      ? new PublishFailure('rate_limited', `A rede recusou: limite de publicações atingido. ${msg}`)
      : null
  }
  if (err.kind === 'transient') return null
  if (err.kind === 'auth') return new PublishFailure('connection_expired', 'A conexão com a rede venceu ou foi revogada; reconecte em Conexões → Minhas redes')
  if (err.kind === 'permission') return new PublishFailure('not_connected', 'A conexão não tem permissão de publicar; reconecte e aceite a permissão de publicar')
  return new PublishFailure('media_rejected', `A rede recusou a publicação: ${msg}`)
}

/**
 * Publica um card (job `publish_card`, exclusivo por card): confere o dono do
 * job, pega o lease, a conexão e a mídia, revalida o card e chama o publicador
 * da rede, que grava checkpoints a cada passo externo. Falha definitiva fecha
 * card e job sem lançar; transitória lança (retry) e libera o lease.
 */
export async function publishCard(deps: JobDeps, data: PublishCardData): Promise<void> {
  const { sql } = deps
  const [row] = await sql<
    {
      id: string
      company_id: string
      platform: Platform
      format: string
      title: string
      content: unknown
      publish_status: string
      publish_job_id: string | null
      publish_state: unknown
      external_container_id: string | null
      published_external_id: string | null
      canvas: unknown
      canvas_export: { hash?: string } | null
    }[]
  >`
    select id, company_id, platform, format, title, content, publish_status, publish_job_id, publish_state,
      external_container_id, published_external_id, canvas, canvas_export
    from public.pipeline_card where id = ${data.cardId} and company_id = ${data.companyId}`
  if (!row || row.publish_status !== 'publishing' || row.publish_job_id !== data.jobId) {
    await failJob(sql, data.jobId, 'superseded')
    return
  }
  await markJobRunning(sql, data.jobId)

  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const takeLease = async () =>
    (
      await sql`
        update public.pipeline_card set publish_lease_until = now() + make_interval(secs => ${PUBLISH_LEASE_SECONDS})
        where id = ${row.id} and (publish_lease_until is null or publish_lease_until < now()) returning id`
    ).length > 0
  if (!(await takeLease())) {
    // Outro worker (ou um que morreu) segura o lease: espera ele vencer em vez de gastar uma tentativa do pg-boss.
    const [l] = await sql<{ ms: number | null }[]>`
      select (extract(epoch from publish_lease_until - now()) * 1000)::int as ms from public.pipeline_card where id = ${row.id}`
    const wait = Math.min(Math.max((l?.ms ?? 0) + 1000, 1000), PUBLISH_LEASE_SECONDS * 1000 + 1000)
    await sleep(wait)
    if (!(await takeLease())) throw new Error('lease_busy: outro worker está publicando este card')
  }

  const releaseLease = () => sql`update public.pipeline_card set publish_lease_until = null where id = ${row.id}`
  const fail = async (f: PublishFailure) => {
    await markPublishFailed(sql, { cardId: row.id, jobId: data.jobId, code: f.code, message: safeErrorText(f.message) })
    await failJob(sql, data.jobId, `${f.code}: ${safeErrorText(f.message)}`)
  }

  let token: ConnectionToken | null = null
  try {
    if (!deps.connections || !deps.cardMedia) throw new PublishFailure('not_configured', 'Publicação não configurada neste servidor')
    const [account] = await sql<{ id: string; handle: string }[]>`
      select id, handle from public.account where company_id = ${row.company_id} and platform = ${row.platform} and kind = 'own'`
    if (!account) throw new PublishFailure('not_connected', 'Não há conta própria nessa rede; cadastre e conecte em Conexões → Minhas redes')
    token = await getConnectionToken(sql, account.id, row.platform)
    if (!token) {
      const [c] = await sql<{ status: string }[]>`
        select status from public.platform_connection where account_id = ${account.id} and platform = ${row.platform}`
      throw c && c.status === 'expired'
        ? new PublishFailure('connection_expired', 'A conexão com a rede venceu; reconecte em Conexões → Minhas redes e tente de novo')
        : new PublishFailure('not_connected', 'A rede não está conectada; conecte em Conexões → Minhas redes e tente de novo')
    }

    const media = await sql<
      { id: string; kind: MediaKind; mime: string; bytes: string | number; path: string; duration_seconds: string | null; width: number | null; height: number | null }[]
    >`
      select id, kind, mime, bytes, path, duration_seconds, width, height from public.card_media
      where card_id = ${row.id} and company_id = ${row.company_id} and status = 'ready' order by position, created_at`
    const mediaList: MediaForPublish[] = media.map((m) => ({
      id: m.id,
      kind: m.kind,
      mime: m.mime,
      bytes: Number(m.bytes),
      path: m.path,
      durationSeconds: m.duration_seconds === null ? null : Number(m.duration_seconds),
      width: m.width,
      height: m.height,
    }))
    const content = json(row.content)
    const check = checkPublishable(
      { platform: row.platform as PublishPlatform, format: row.format, content, title: row.title },
      mediaList.map((m) => ({ ...m, status: 'ready' as const })),
    )
    if (!check.ok) throw new PublishFailure('not_publishable', `O card não pode ser publicado: ${check.problems.join('; ')}`)
    if (row.canvas && !canvasFresh(row.canvas, row.canvas_export)) {
      throw new PublishFailure('canvas_not_exported', 'As imagens do carrossel do Canva estão desatualizadas; abra o carrossel no app artify e agende de novo')
    }

    const ctx: PublisherCtx = {
      deps,
      jobId: data.jobId,
      card: {
        id: row.id,
        companyId: row.company_id,
        platform: row.platform,
        format: row.format,
        title: row.title,
        content,
        externalContainerId: row.external_container_id,
        publishedExternalId: row.published_external_id,
        state: json(row.publish_state),
      },
      media: mediaList,
      account,
      token,
      text: composePublishText(row.platform as PublishPlatform, row.format, content),
      async saveState(patch, cols = {}) {
        Object.assign(ctx.card.state, patch)
        if (cols.externalContainerId !== undefined) ctx.card.externalContainerId = cols.externalContainerId
        if (cols.publishedExternalId !== undefined) ctx.card.publishedExternalId = cols.publishedExternalId
        await sql`
          update public.pipeline_card
          set publish_state = publish_state || ${JSON.stringify(patch)}::jsonb,
              external_container_id = ${cols.externalContainerId === undefined ? sql`external_container_id` : cols.externalContainerId},
              published_external_id = ${cols.publishedExternalId === undefined ? sql`published_external_id` : cols.publishedExternalId}
          where id = ${row.id}`
      },
      async renewLease() {
        await sql`
          update public.pipeline_card set publish_lease_until = now() + make_interval(secs => ${PUBLISH_LEASE_SECONDS})
          where id = ${row.id}`
      },
      sleep,
    }

    const result = row.platform === 'instagram' ? await publishInstagram(ctx) : await publishLinkedIn(ctx)

    await sql`
      update public.pipeline_card
      set publish_status = 'published', published_at = coalesce(published_at, now()),
          published_external_id = ${result.externalId}, published_url = ${result.url},
          published_post_id = coalesce(${result.postId}::uuid, published_post_id),
          status = 'published', publish_lease_until = null, publish_error = null, publish_error_code = null,
          position = coalesce((select min(position) - 1 from public.pipeline_card
                               where company_id = ${row.company_id} and status = 'published' and id <> ${row.id}), 0)
      where id = ${row.id}`
    await finishJob(sql, data.jobId)
  } catch (err) {
    if (err instanceof PublishFailure) return fail(err)
    if (err instanceof OfficialApiError) {
      if (err.kind === 'auth' && token) await reportConnectionFailure(sql, token.connectionId, err)
      const definitive = definitiveOf(err)
      if (definitive) return fail(definitive)
    }
    await releaseLease()
    throw err
  }
}
