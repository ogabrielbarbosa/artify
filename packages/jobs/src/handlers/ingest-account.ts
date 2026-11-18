import { and, eq } from 'drizzle-orm'
import { createServiceDb, schema, type Sql } from '@repo/db'
import { OfficialApiError, type Post } from '@repo/integrations'
import { ownSourceFor, type OwnSource } from '../connections/own-source.js'
import { reportConnectionFailure } from '../connections/store.js'
import type { AnalyzePostData, JobDeps } from '../deps.js'
import { INGEST_POST_LIMIT } from '../config.js'
import { failJob, isCanceled, startJob } from '../store/jobs.js'
import { saveJobItems, type JobItem } from '../store/job-items.js'
import { refreshProfile } from './profile.js'
import { upsertPosts } from '../store/posts.js'
import { storeThumbnails } from '../store/thumbs.js'

export type AccountJobData = { accountId: string; companyId: string; jobId: string }

/**
 * Caminho comum de `ingestAccount` e `syncAccount`. Com `profile`, coleta o
 * perfil antes (`refreshProfile`); sem, só confere que a conta existe. Erros do
 * Apify lançam (o pg-boss faz o retry); perfil inexistente ou privado é
 * definitivo e não lança. I — grava um `job_item` por item que a rede devolveu
 * e para nos checkpoints se a pessoa cancelou: antes do perfil, antes do fetch
 * e depois dele (aí grava o que veio e não enfileira análise).
 */
export async function collectAccount(
  deps: JobDeps,
  data: AccountJobData,
  opts: { newerThan?: Date; profile: boolean },
): Promise<void> {
  const db = createServiceDb(deps.sql)
  const where = and(eq(schema.account.id, data.accountId), eq(schema.account.companyId, data.companyId))

  if (await isCanceled(deps.sql, data.jobId)) return
  if (opts.profile) {
    const result = await refreshProfile(deps, { companyId: data.companyId, accountId: data.accountId })
    if (result !== 'ok') {
      await failJob(deps.sql, data.jobId, result)
      return
    }
  }

  const [account] = await db
    .select({
      handle: schema.account.handle,
      platform: schema.account.platform,
      kind: schema.account.kind,
      platformData: schema.account.platformData,
    })
    .from(schema.account)
    .where(where)
  if (!account) {
    // Conta removida depois de enfileirar: nada a coletar, sem retry.
    await failJob(deps.sql, data.jobId, 'account_deleted')
    return
  }

  if (await isCanceled(deps.sql, data.jobId)) return
  const fetchOpts = { limit: INGEST_POST_LIMIT, ...(opts.newerThan ? { newerThan: opts.newerThan } : {}) }
  // F — conta própria conectada: o oficial é a fonte; caiu (auth, permissão, cota), o Apify no mesmo run.
  const own = await ownSourceFor(deps, { id: data.accountId, kind: account.kind, platform: account.platform, handle: account.handle })
  const officialPosts = own.kind === 'official' ? await officialPostsOf(deps, own, data, fetchOpts) : null
  // Pelo Apify com a marca de @ em conflito (ver `refreshProfile`): o @ antigo pode ser de outra pessoa,
  // e os posts dela entrariam na conta própria. Pula a coleta até o oficial resolver; o job fecha sem posts.
  const conflict = (account.platformData as { handle_conflict?: unknown } | null)?.handle_conflict
  if (!officialPosts && account.kind === 'own' && conflict) {
    console.log(`collect: conta ${data.accountId} com @ em conflito (${String(conflict)}); coleta pelo Apify pulada até reconectar`)
    await startJob(deps.sql, data.jobId, 0)
    return
  }
  const fetched = officialPosts ?? (await deps.platforms[account.platform].fetchPosts(account.handle, fetchOpts))
  // O actor pode devolver posts fixados antigos mesmo com `onlyPostsNewerThan`.
  const newerThan = opts.newerThan
  const inWindow = (p: Post) => !newerThan || p.postedAt >= newerThan
  const posts = fetched.filter(inWindow)

  const upserted = await upsertPosts(deps.sql, {
    companyId: data.companyId,
    accountId: data.accountId,
    platform: account.platform,
    jobId: data.jobId,
    posts,
    capturedAt: deps.now(),
    ...(officialPosts ? { source: 'official_basic' as const } : {}),
  })
  const fresh = upserted.filter((u) => u.isNew)
  const byExternal = new Map(upserted.map((u) => [u.post.externalId, u]))
  const items = fetched.map((p, position): JobItem => {
    const u = inWindow(p) ? byExternal.get(p.externalId) : undefined
    return {
      position,
      externalId: p.externalId,
      postId: u?.postId ?? null,
      fate: u ? (u.isNew ? 'new' : 'existing') : p.isPinned ? 'skipped_pinned' : 'skipped_old',
      raw: p.raw,
    }
  })
  await saveJobItems(deps.sql, {
    companyId: data.companyId,
    jobId: data.jobId,
    source: officialPosts ? 'official' : 'apify',
    items,
  })
  await storeThumbnails(deps, { companyId: data.companyId, posts: upserted })
  // Cancelado durante o fetch: o que veio fica (posts e itens); os novos ficam `pending`, sem análise.
  if (await isCanceled(deps.sql, data.jobId)) return

  // Num retry da ingestão, os mesmos posts voltam como `isNew` (first_job_id é
  // este job) e são reenviados com o mesmo `singletonKey` `${jobId}:${postId}`
  // (`bossEnqueue`): a política `exclusive` de `analyze_post` descarta o envio
  // se a análise da 1ª tentativa ainda está na fila ou rodando, e ela conta uma
  // vez só no progresso zerado aqui. Janela que sobra: uma análise que avança o
  // job depois do `startJob` abaixo e termina antes do reenvio dela roda de novo
  // e conta duas vezes, fechando o job um pouco antes. A análise em si não
  // duplica (unique por post+model) e job fechado não reabre.
  await startJob(deps.sql, data.jobId, fresh.length)
  for (const { postId, post } of fresh) {
    const payload: AnalyzePostData = { postId, companyId: data.companyId, jobId: data.jobId, media: post.media }
    await deps.enqueue('analyze_post', payload)
  }
}

/** F — métricas que o score precisa e a lista de mídias não traz. */
export const NEW_POST_INSIGHTS = ['views', 'shares'] as const

async function existingExternalIds(sql: Sql, accountId: string, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set()
  const rows = await sql<{ external_id: string }[]>`
    select external_id from public.post where account_id = ${accountId} and external_id in ${sql(ids)}`
  return new Set(rows.map((r) => r.external_id))
}

/**
 * F — posts da conta conectada pelo oficial, com o enriquecimento do Apify só
 * para o vídeo que a Meta não entrega (áudio licenciado) e views/shares dos
 * posts novos pelos insights. Erro da rede que não é transitório → `null` (o
 * chamador coleta pelo Apify); `auth`/`permission` também marcam a conexão.
 * Transitório lança (retry).
 */
async function officialPostsOf(
  deps: JobDeps,
  own: Extract<OwnSource, { kind: 'official' }>,
  data: AccountJobData,
  opts: { limit: number; newerThan?: Date },
): Promise<Post[] | null> {
  let posts: Post[]
  try {
    posts = await own.source.fetchPosts(opts)
  } catch (err) {
    if (!(err instanceof OfficialApiError) || err.kind === 'transient') throw err
    if (err.kind === 'auth' || err.kind === 'permission') await reportConnectionFailure(deps.sql, own.connectionId, err)
    console.log(`collect: conta ${data.accountId} volta ao Apify (${err.kind})`)
    return null
  }
  const known = await existingExternalIds(deps.sql, data.accountId, posts.map((p) => p.externalId))
  const out: Post[] = []
  for (const p of posts) {
    if (known.has(p.externalId)) {
      out.push(p)
      continue
    }
    let post = p
    if (post.format === 'reel' && !post.media.videoUrl) post = await withApifyVideo(deps, post)
    out.push(await withNewPostInsights(deps, own, post))
  }
  return out
}

/** Vídeo pelo Apify quando a Meta omite o `media_url`; outro post ou nada → segue sem vídeo. */
export async function withApifyVideo(deps: JobDeps, post: Post): Promise<Post> {
  try {
    const fresh = await deps.platforms.instagram.fetchPost(post.url)
    if (fresh && fresh.externalId === post.externalId && fresh.media.videoUrl) {
      return { ...post, media: { ...post.media, videoUrl: fresh.media.videoUrl } }
    }
  } catch (err) {
    console.error(`collect: vídeo do post ${post.externalId} pelo Apify:`, err instanceof Error ? err.message : err)
  }
  return post
}

async function withNewPostInsights(deps: JobDeps, own: Extract<OwnSource, { kind: 'official' }>, post: Post): Promise<Post> {
  const mediaId = String(post.platformData.ig_media_id ?? '')
  if (!mediaId) return post
  try {
    const m = await own.ig.getMediaInsights(mediaId, NEW_POST_INSIGHTS)
    return { ...post, views: m.views ?? null, shares: m.shares ?? null }
  } catch (err) {
    if (!(err instanceof OfficialApiError) || err.kind === 'transient') throw err
    if (err.kind === 'auth' || err.kind === 'permission') await reportConnectionFailure(deps.sql, own.connectionId, err)
    return post
  }
}

/** Perfil + últimos `INGEST_POST_LIMIT` posts; um `analyze_post` por post novo. */
export function ingestAccount(deps: JobDeps, data: AccountJobData): Promise<void> {
  return collectAccount(deps, data, { profile: true })
}
