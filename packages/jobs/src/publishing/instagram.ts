import type { IgMedia, InstagramOfficial, Post } from '@repo/integrations'
import { CARD_MEDIA_FETCH_TTL_SECONDS } from '../card-media.js'
import {
  CRON_TZ,
  IG_PUBLISH_LIMIT_PER_24H,
  PUBLISH_POLL_INTERVAL_SECONDS,
  PUBLISH_POLL_MAX_SECONDS,
} from '../config.js'
import type { AnalyzePostData } from '../deps.js'
import { upsertPosts } from '../store/posts.js'
import { normalizeText, PublishFailure, type PublisherCtx, type PublishResult } from './publish-card.js'

/**
 * Checkpoints do Instagram em `publish_state`:
 * `{ v: 1, children?: {mediaId, containerId}[], containerCreatedAt?, publishCalledAt?, mediaId? }`.
 * Nunca chama `media_publish` duas vezes: container `PUBLISHED`, ou tentativa
 * que chegou a `publishCalledAt` sem `mediaId`, recupera pela lista de mídias
 * recentes; não achou → `publish_unconfirmed`.
 */
type IgState = {
  v?: number
  children?: { mediaId: string; containerId: string }[]
  containerCreatedAt?: string
  publishCalledAt?: string
  mediaId?: string
}

const RECOVER_WINDOW_MS = 60_000

function hhmm(d: Date): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: CRON_TZ, hour: '2-digit', minute: '2-digit' }).format(d)
}

async function recover(ctx: PublisherCtx, ig: InstagramOfficial, state: IgState): Promise<IgMedia | null> {
  const since = state.containerCreatedAt ?? state.publishCalledAt
  const from = since ? new Date(since).getTime() - RECOVER_WINDOW_MS : 0
  const want = normalizeText(ctx.text)
  const recent = await ig.listRecentMedia(ctx.token.externalUserId, 25)
  return recent.find((m) => m.timestamp.getTime() >= from && normalizeText(m.caption) === want) ?? null
}

/** Publicações do autor.ai na mesma conta do Instagram nas últimas 24 h, somando as companies conectadas a ela. */
async function ourLast24h(ctx: PublisherCtx): Promise<{ count: number; oldest: Date | null }> {
  const [r] = await ctx.deps.sql<{ n: number; oldest: string | null }[]>`
    select count(*)::int as n, min(c.published_at) as oldest
    from public.pipeline_card c
    join public.platform_connection pc on pc.company_id = c.company_id and pc.platform = 'instagram'
    where pc.external_user_id = ${ctx.token.externalUserId}
      and c.platform = 'instagram' and c.published_at > now() - interval '24 hours'`
  return { count: r!.n, oldest: r!.oldest ? new Date(r!.oldest) : null }
}

async function checkLimit(ctx: PublisherCtx, ig: InstagramOfficial): Promise<void> {
  const ours = await ourLast24h(ctx)
  const limit = await ig.getPublishingLimit(ctx.token.externalUserId)
  const cap = Math.min(limit.total > 0 ? limit.total : IG_PUBLISH_LIMIT_PER_24H, IG_PUBLISH_LIMIT_PER_24H)
  const used = Math.max(ours.count, limit.used)
  if (used >= cap) {
    const after = new Date((ours.oldest ?? new Date()).getTime() + 24 * 3_600_000)
    throw new PublishFailure('rate_limited', `Limite de ${cap} publicações em 24 h; tente depois de ${hhmm(after)}`)
  }
}

async function createContainers(ctx: PublisherCtx, ig: InstagramOfficial, state: IgState): Promise<string> {
  const store = ctx.deps.cardMedia!
  const igUser = ctx.token.externalUserId
  const url = (path: string) => store.createDownloadUrl(path, CARD_MEDIA_FETCH_TTL_SECONDS)
  if (ctx.card.format === 'reel') {
    const video = ctx.media.find((m) => m.kind === 'video')!
    const cover = ctx.media.find((m) => m.kind === 'image')
    const { containerId } = await ig.createContainer(igUser, {
      kind: 'reel',
      videoUrl: await url(video.path),
      caption: ctx.text,
      shareToFeed: true,
      ...(cover ? { coverUrl: await url(cover.path) } : {}),
    })
    await ctx.saveState({ containerCreatedAt: new Date().toISOString() }, { externalContainerId: containerId })
    return containerId
  }
  const children = [...(state.children ?? [])]
  for (const m of ctx.media.filter((x) => x.kind === 'image')) {
    if (children.some((c) => c.mediaId === m.id)) continue
    const { containerId } = await ig.createContainer(igUser, { kind: 'carousel_image', imageUrl: await url(m.path) })
    children.push({ mediaId: m.id, containerId })
    await ctx.saveState({ children })
  }
  const order = ctx.media.filter((x) => x.kind === 'image').map((m) => children.find((c) => c.mediaId === m.id)!.containerId)
  const { containerId } = await ig.createContainer(igUser, { kind: 'carousel', children: order, caption: ctx.text })
  await ctx.saveState({ containerCreatedAt: new Date().toISOString() }, { externalContainerId: containerId })
  return containerId
}

/** Espera o container ficar `FINISHED` (30 s entre consultas, até 10 min, renovando o lease). */
async function waitFinished(ctx: PublisherCtx, ig: InstagramOfficial, containerId: string): Promise<'FINISHED' | 'PUBLISHED'> {
  const deadline = PUBLISH_POLL_MAX_SECONDS / PUBLISH_POLL_INTERVAL_SECONDS
  for (let i = 0; ; i++) {
    const st = await ig.getContainer(containerId)
    if (st.status === 'FINISHED') return 'FINISHED'
    if (st.status === 'ERROR') {
      throw new PublishFailure('container_error', `O Instagram não processou a mídia: ${st.detail ?? 'erro sem detalhe'}`)
    }
    if (st.status === 'EXPIRED') throw new PublishFailure('container_expired', 'O container do Instagram venceu; tente de novo')
    if (st.status === 'PUBLISHED') return 'PUBLISHED'
    if (i >= deadline) throw new Error('still_processing: o Instagram ainda está processando a mídia')
    await ctx.renewLease()
    await ctx.sleep(PUBLISH_POLL_INTERVAL_SECONDS * 1000)
  }
}

async function finish(ctx: PublisherCtx, ig: InstagramOfficial, mediaId: string): Promise<PublishResult> {
  const m = await ig.getMedia(mediaId)
  const format = ctx.card.format === 'carousel' ? 'carousel' : 'reel'
  const post: Post = {
    externalId: m.shortcode,
    ownerHandle: ctx.account.handle,
    format,
    url: m.permalink,
    thumbnailUrl: m.thumbnailUrl ?? (format === 'carousel' ? m.mediaUrl : null),
    caption: m.caption,
    postedAt: m.timestamp,
    durationSeconds: ctx.media.find((x) => x.kind === 'video')?.durationSeconds ?? null,
    isPinned: false,
    views: null,
    likes: null,
    comments: null,
    shares: null,
    platformData: { ig_media_id: m.id, published_by: 'autor.ai' },
    media: { videoUrl: null, slideUrls: [] },
  }
  const [up] = await upsertPosts(ctx.deps.sql, {
    companyId: ctx.card.companyId,
    accountId: ctx.account.id,
    platform: 'instagram',
    jobId: ctx.jobId,
    posts: [post],
    capturedAt: ctx.deps.now(),
  })
  const store = ctx.deps.cardMedia!
  const url = (p: string) => store.createDownloadUrl(p, CARD_MEDIA_FETCH_TTL_SECONDS)
  const video = ctx.media.find((x) => x.kind === 'video')
  // A análise usa o arquivo que a pessoa subiu (URLs assinadas de 1 h, só no payload).
  const analyze: AnalyzePostData = {
    postId: up!.postId,
    companyId: ctx.card.companyId,
    jobId: null,
    media:
      format === 'reel' && video
        ? { videoUrl: await url(video.path), slideUrls: [] }
        : { videoUrl: null, slideUrls: await Promise.all(ctx.media.filter((x) => x.kind === 'image').map((x) => url(x.path))) },
  }
  await ctx.deps.enqueue('analyze_post', analyze)
  return { externalId: m.id, url: m.permalink, postId: up!.postId }
}

async function publishStep(ctx: PublisherCtx, ig: InstagramOfficial, containerId: string): Promise<string> {
  const [c] = await ctx.deps.sql<{ status: string }[]>`
    select status from public.platform_connection where id = ${ctx.token.connectionId}`
  if (!c || c.status !== 'active') {
    throw new PublishFailure('not_connected', 'A conexão foi desfeita antes da publicação; nada foi publicado')
  }
  await ctx.saveState({ v: 1, publishCalledAt: new Date().toISOString() })
  const { mediaId } = await ig.publishContainer(ctx.token.externalUserId, containerId)
  await ctx.saveState({ mediaId }, { publishedExternalId: mediaId })
  return mediaId
}

/** Container já `PUBLISHED`: acha o post pela lista (nunca publica de novo). */
async function recovered(ctx: PublisherCtx, ig: InstagramOfficial, state: IgState): Promise<PublishResult> {
  const found = await recover(ctx, ig, state)
  if (!found) {
    throw new PublishFailure(
      'publish_unconfirmed',
      'O Instagram diz que publicou, mas o post não apareceu na conta; confira no seu perfil antes de tentar de novo',
    )
  }
  await ctx.saveState({ mediaId: found.id }, { publishedExternalId: found.id })
  return finish(ctx, ig, found.id)
}

export async function publishInstagram(ctx: PublisherCtx): Promise<PublishResult> {
  const ig = ctx.deps.connections!.instagram!.client(ctx.token.accessToken)
  const state = ctx.card.state as IgState
  if (state.mediaId) return finish(ctx, ig, state.mediaId)

  let containerId = ctx.card.externalContainerId
  if (containerId) {
    const st = await ig.getContainer(containerId)
    if (st.status === 'PUBLISHED') return recovered(ctx, ig, state)
    if (st.status === 'ERROR') {
      throw new PublishFailure('container_error', `O Instagram não processou a mídia: ${st.detail ?? 'erro sem detalhe'}`)
    }
    if (st.status === 'EXPIRED') {
      await ctx.saveState({ children: [], containerCreatedAt: null }, { externalContainerId: null })
      state.children = []
      containerId = null
    }
  }

  if (!containerId) {
    if (state.publishCalledAt) {
      const found = await recover(ctx, ig, state)
      if (found) {
        await ctx.saveState({ mediaId: found.id }, { publishedExternalId: found.id })
        return finish(ctx, ig, found.id)
      }
      throw new PublishFailure(
        'publish_unconfirmed',
        'Não deu para confirmar se o post saiu; confira no seu perfil antes de tentar de novo',
      )
    }
    await checkLimit(ctx, ig)
    containerId = await createContainers(ctx, ig, state)
  }

  if ((await waitFinished(ctx, ig, containerId)) === 'PUBLISHED') return recovered(ctx, ig, state)
  const mediaId = await publishStep(ctx, ig, containerId)
  return finish(ctx, ig, mediaId)
}
