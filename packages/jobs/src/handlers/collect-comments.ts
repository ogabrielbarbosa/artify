import { OfficialApiError, type IgMedia, type InstagramOfficial } from '@repo/integrations'
import { clusterComments } from '../comments/cluster.js'
import { discardReason, normalizeKeyword, type DiscardReason } from '../comments/filter.js'
import {
  linkOrphanComments,
  mediaState,
  postIdsByShortcode,
  saveComments,
  saveMediaState,
} from '../comments/store.js'
import { COMMENTS_RECENT_MEDIA_LIMIT, COMMENTS_WINDOW_DAYS } from '../config.js'
import { getConnectionToken, reportConnectionFailure } from '../connections/store.js'
import type { JobDeps } from '../deps.js'
import { failJob, finishJob, isCanceled, markJobRunning } from '../store/jobs.js'

export type CollectCommentsData = { jobId: string; companyId: string; accountId: string }

const DAY = 24 * 3600 * 1000
/** Mídia com a mesma contagem lida há menos disto é pulada (incremental). */
const FRESH_MS = DAY

/**
 * Job `collect_comments` (spec E1): lê os comentários dos posts dos últimos 30
 * dias da conta própria do Instagram pela API oficial, grava o mínimo e agrupa
 * em perguntas do público. Token recusado marca a conexão e falha sem retry;
 * erro de rede/limite relança (retry do pg-boss).
 */
export async function collectComments(deps: JobDeps, data: CollectCommentsData): Promise<void> {
  const { sql } = deps
  const { jobId, companyId, accountId } = data
  if (await isCanceled(sql, jobId)) return
  if (!deps.connections?.instagram) return failJob(sql, jobId, 'not_configured')
  const token = await getConnectionToken(sql, accountId, 'instagram')
  if (!token) return failJob(sql, jobId, 'not_connected')
  await markJobRunning(sql, jobId)

  const [acc] = await sql<{ handle: string | null }[]>`select handle from public.account where id = ${accountId}`
  const [bp] = await sql<{ cta_kind: string | null; cta_detail: string | null }[]>`
    select cta_kind, cta_detail from public.business_profile where company_id = ${companyId}`
  const ctaKeyword = bp?.cta_kind === 'dm_keyword' && bp.cta_detail ? normalizeKeyword(bp.cta_detail) || null : null
  const owner = { ownerId: token.externalUserId, ownerHandle: token.username ?? acc?.handle ?? null, ctaKeyword }

  const ig = deps.connections.instagram.client(token.accessToken)
  const now = deps.now()
  try {
    const since = now.getTime() - COMMENTS_WINDOW_DAYS * DAY
    const medias = (await ig.listRecentMedia(token.externalUserId, COMMENTS_RECENT_MEDIA_LIMIT)).filter(
      (m) => m.timestamp.getTime() >= since,
    )
    await sql`update public.job set total = ${medias.length}, progress = 0 where id = ${jobId} and status <> 'canceled'`
    await linkOrphanComments(sql, accountId)
    const state = await mediaState(sql, accountId)
    const posts = await postIdsByShortcode(sql, accountId, medias.map((m) => m.shortcode))
    const discarded: Partial<Record<DiscardReason, number>> = {}
    let saved = 0
    let read = 0
    let denied: OfficialApiError | null = null

    for (const m of medias) {
      // I — cancelado: o que já foi lido fica; não agrupa nem fecha (o job já está `canceled`).
      if (await isCanceled(sql, jobId)) return
      const prev = state.get(m.id)
      const fresh =
        prev && prev.commentsCount === m.commentsCount && now.getTime() - prev.collectedAt.getTime() < FRESH_MS
      if (!fresh) {
        const r = await collectMedia(deps, ig, { companyId, accountId, media: m, postId: posts.get(m.shortcode) ?? null }, owner, discarded, now)
        if (r instanceof OfficialApiError) denied = r
        else {
          saved += r
          read++
        }
      } else read++
      await sql`update public.job set progress = progress + 1 where id = ${jobId} and status <> 'canceled'`
    }
    // Todas as mídias recusadas por permissão: o escopo de comentários saiu da conexão.
    if (denied && read === 0) throw denied
    console.log(`collect_comments ${jobId}: ${medias.length} mídias, ${saved} comentários gravados, descartes`, discarded)
  } catch (err) {
    if (err instanceof OfficialApiError && (err.kind === 'auth' || err.kind === 'permission')) {
      await reportConnectionFailure(sql, token.connectionId, err)
      return failJob(sql, jobId, err.kind === 'auth' ? 'connection_invalid' : 'missing_scope')
    }
    throw err
  }

  // I — cancelado durante a última mídia: não chama o Gemini para agrupar.
  if (await isCanceled(sql, jobId)) return
  await clusterComments(deps, companyId)
  await finishJob(sql, jobId)
}

/**
 * Lê, filtra e grava os comentários de uma mídia. Mídia sumida ou inválida na
 * Graph é pulada (0); sem permissão nessa mídia (post colab, anúncio) também é
 * pulada e o erro volta para o handler decidir se a conta inteira perdeu o escopo.
 */
async function collectMedia(
  deps: JobDeps,
  ig: InstagramOfficial,
  a: { companyId: string; accountId: string; media: IgMedia; postId: string | null },
  owner: Parameters<typeof discardReason>[1],
  discarded: Partial<Record<DiscardReason, number>>,
  now: Date,
): Promise<number | OfficialApiError> {
  let comments
  try {
    comments = await ig.listComments(a.media.id)
  } catch (err) {
    if (err instanceof OfficialApiError && (err.kind === 'not_found' || err.kind === 'invalid')) {
      console.warn(`collect_comments: mídia ${a.media.id} pulada (${err.kind})`)
      return 0
    }
    if (err instanceof OfficialApiError && err.kind === 'permission') {
      console.warn(`collect_comments: mídia ${a.media.id} pulada (sem permissão)`)
      return err
    }
    throw err
  }
  const keep = comments.filter((c) => {
    const why = discardReason(c, owner)
    if (why) discarded[why] = (discarded[why] ?? 0) + 1
    return why === null
  })
  const n = await saveComments(deps.sql, { ...a, comments: keep })
  await saveMediaState(deps.sql, { ...a, at: now })
  return n
}
