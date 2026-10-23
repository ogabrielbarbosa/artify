import type { LiPostInput, LinkedInOfficial, UploadSource } from '@repo/integrations'
import {
  LINKEDIN_SYNC_AFTER_PUBLISH_SECONDS,
  PUBLISH_POLL_INTERVAL_SECONDS,
  PUBLISH_POLL_MAX_SECONDS,
} from '../config.js'
import { createJob } from '../store/jobs.js'
import { normalizeText, PublishFailure, type MediaForPublish, type PublisherCtx, type PublishResult } from './publish-card.js'

/**
 * Checkpoints do LinkedIn em `publish_state`:
 * `{ v: 1, assets?: {mediaId, urn}[], postCalledAt?, postUrn?, textPrefix }`.
 * Chamada de post feita sem resposta → `publish_unconfirmed` (sem
 * `r_member_social` não dá para listar os posts da pessoa; nunca repostamos).
 */
type LiState = {
  v?: number
  assets?: { mediaId: string; urn: string }[]
  postCalledAt?: string
  postUrn?: string
  textPrefix?: string
}

/** Começo do texto para ligar o post do Apify ao card (o mesmo corte do SQL de `linkPublishedCards`). */
export const textPrefixOf = (text: string) => [...normalizeText(text)].slice(0, 200).join('')

const postUrl = (urn: string) => `https://www.linkedin.com/feed/update/${urn}/`

function sourceOf(ctx: PublisherCtx, m: MediaForPublish): UploadSource {
  const store = ctx.deps.cardMedia!
  return { bytes: m.bytes, mime: m.mime, open: (range) => store.open(m.path, range) }
}

async function waitAvailable(ctx: PublisherCtx, li: LinkedInOfficial, urn: string): Promise<void> {
  const max = PUBLISH_POLL_MAX_SECONDS / PUBLISH_POLL_INTERVAL_SECONDS
  for (let i = 0; ; i++) {
    const st = await li.getAssetStatus(urn)
    if (st === 'AVAILABLE') return
    if (st === 'PROCESSING_FAILED') {
      throw new PublishFailure('media_rejected', 'O LinkedIn não conseguiu processar o arquivo; confira o formato e tente de novo')
    }
    if (i >= max) throw new Error('still_processing: o LinkedIn ainda está processando a mídia')
    await ctx.renewLease()
    await ctx.sleep(PUBLISH_POLL_INTERVAL_SECONDS * 1000)
  }
}

export async function publishLinkedIn(ctx: PublisherCtx): Promise<PublishResult> {
  const li = ctx.deps.connections!.linkedin!.client(ctx.token.accessToken)
  const state = ctx.card.state as LiState
  const author = `urn:li:person:${ctx.token.externalUserId}`

  if (!state.postUrn) {
    if (state.postCalledAt) {
      throw new PublishFailure(
        'publish_unconfirmed',
        'Não deu para confirmar se o post saiu; confira no seu perfil antes de tentar de novo',
      )
    }
    const assets = [...(state.assets ?? [])]
    for (const m of ctx.media) {
      if (assets.some((a) => a.mediaId === m.id)) continue
      const src = sourceOf(ctx, m)
      const { urn } =
        m.kind === 'video'
          ? await li.uploadVideo(author, src)
          : m.kind === 'document'
            ? await li.uploadDocument(author, src)
            : await li.uploadImage(author, src)
      assets.push({ mediaId: m.id, urn })
      await ctx.saveState({ v: 1, assets })
    }
    for (const m of ctx.media) {
      if (m.kind === 'image') continue
      await waitAvailable(ctx, li, assets.find((a) => a.mediaId === m.id)!.urn)
    }

    const urns = ctx.media.map((m) => assets.find((a) => a.mediaId === m.id)!.urn)
    const title = [...ctx.card.title].slice(0, 200).join('')
    let content: LiPostInput['content']
    if (ctx.card.format === 'image') {
      content = urns.length === 1 ? { media: { id: urns[0]! } } : { multiImage: { images: urns.map((id) => ({ id })) } }
    } else if (ctx.card.format === 'video' || ctx.card.format === 'document') {
      content = { media: { id: urns[0]!, title } }
    }
    await ctx.saveState({ v: 1, postCalledAt: new Date().toISOString(), textPrefix: textPrefixOf(ctx.text) })
    const { postUrn } = await li.createPost({ authorUrn: author, commentary: ctx.text, ...(content ? { content } : {}) })
    await ctx.saveState({ postUrn }, { publishedExternalId: postUrn })
    state.postUrn = postUrn
  }

  // O post entra na biblioteca pelo sync da conta própria (o id do Apify é outro número que o URN).
  const jobId = await createJob(ctx.deps.sql, {
    companyId: ctx.card.companyId,
    kind: 'sync_account',
    accountId: ctx.account.id,
    origin: 'automation',
    originDetail: 'publish_card',
    createdBy: null,
  })
  await ctx.deps.enqueue(
    'sync_account',
    { accountId: ctx.account.id, companyId: ctx.card.companyId, jobId },
    { startAfterSeconds: LINKEDIN_SYNC_AFTER_PUBLISH_SECONDS },
  )
  return { externalId: state.postUrn!, url: postUrl(state.postUrn!), postId: null }
}
