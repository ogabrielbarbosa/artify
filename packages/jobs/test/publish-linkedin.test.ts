import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import type { LiAssetStatus, Post } from '@repo/integrations'
import { publishCard } from '../src/publishing/publish-card.js'
import { textPrefixOf } from '../src/publishing/linkedin.js'
import { upsertPosts } from '../src/store/posts.js'
import { endTestSql, testSql } from './fakes.js'
import { callsTo, fakeLinkedInOfficial, useTestKeys } from './fakes-official.js'
import { created, newJob } from './helpers.js'
import { cardRow, publishSetup } from './publish-helpers.js'

beforeAll(() => useTestKeys())
afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

const data = (s: { jobId: string; u: { companyId: string }; cardId: string }) => ({ jobId: s.jobId, companyId: s.u.companyId, cardId: s.cardId })
const jpg = { kind: 'image' as const, mime: 'image/jpeg' }
const li = (o: Parameters<typeof publishSetup>[0]) => publishSetup({ platform: 'linkedin', ...o })

describe('publishCard (LinkedIn)', () => {
  it('texto: só commentary, card publicado e sync 20 min depois', async () => {
    const s = await li({ format: 'text', content: { hook: 'Gancho', body: 'Corpo (com parênteses)', hashtags: ['ia'] } })
    await publishCard(s.deps, data(s))
    const [post] = callsTo(s.li, 'createPost')
    expect(post!.args[0]).toEqual({ authorUrn: 'urn:li:person:782bbtaQ', commentary: 'Gancho\n\nCorpo (com parênteses)\n\n#ia' })
    const card = await cardRow(s.cardId)
    expect(card).toMatchObject({
      publish_status: 'published',
      published_external_id: 'urn:li:share:7001',
      published_url: 'https://www.linkedin.com/feed/update/urn:li:share:7001/',
    })
    expect(card.publish_state.textPrefix).toBe('Gancho Corpo (com parênteses) #ia')
    const sync = s.enqueued.find((e) => e.queue === 'sync_account')!
    expect(sync.opts).toEqual({ startAfterSeconds: 1200 })
    expect(sync.data.accountId).toBe(s.accountId)
  })

  it('imagem: 1 → media; 3 → multiImage', async () => {
    const one = await li({ format: 'image', media: [jpg] })
    await publishCard(one.deps, data(one))
    expect((callsTo(one.li, 'createPost')[0]!.args[0] as { content: unknown }).content).toEqual({ media: { id: expect.stringMatching(/^urn:li:image:/) } })
    const three = await li({ format: 'image', media: [jpg, jpg, { kind: 'image', mime: 'image/png' }] })
    await publishCard(three.deps, data(three))
    const content = (callsTo(three.li, 'createPost')[0]!.args[0] as { content: { multiImage: { images: unknown[] } } }).content
    expect(content.multiImage.images).toHaveLength(3)
  })

  it('vídeo: lê por range do Storage, espera AVAILABLE e manda o título', async () => {
    const statuses: LiAssetStatus[] = ['PROCESSING', 'AVAILABLE']
    let i = 0
    const fake = fakeLinkedInOfficial({
      uploadVideo: async (_owner, src) => {
        const r = await new Response(await src.open({ start: 0, end: 9 })).arrayBuffer()
        expect(r.byteLength).toBe(10)
        return { urn: 'urn:li:video:v1' }
      },
      getAssetStatus: async () => statuses[Math.min(i++, 1)]!,
    })
    const s = await li({ format: 'video', content: { caption: 'Vídeo' }, media: [{ kind: 'video', mime: 'video/mp4', bytes: 5000 }], official: { li: fake } })
    await publishCard(s.deps, data(s))
    expect(callsTo(fake, 'getAssetStatus')).toHaveLength(2)
    expect((callsTo(fake, 'createPost')[0]!.args[0] as { content: unknown }).content).toEqual({ media: { id: 'urn:li:video:v1', title: 'Título do card' } })
    expect((await cardRow(s.cardId)).publish_status).toBe('published')
  })

  it('documento e PROCESSING_FAILED', async () => {
    const doc = await li({ format: 'document', content: { caption: 'Doc' }, media: [{ kind: 'document', mime: 'application/pdf' }] })
    await publishCard(doc.deps, data(doc))
    expect(callsTo(doc.li, 'uploadDocument')).toHaveLength(1)
    expect((await cardRow(doc.cardId)).publish_status).toBe('published')
    const bad = await li({
      format: 'document',
      content: { caption: 'Doc' },
      media: [{ kind: 'document', mime: 'application/pdf' }],
      official: { li: fakeLinkedInOfficial({ getAssetStatus: async () => 'PROCESSING_FAILED' }) },
    })
    await publishCard(bad.deps, data(bad))
    expect((await cardRow(bad.cardId)).publish_error_code).toBe('media_rejected')
  })

  it('chamada de post sem resposta → publish_unconfirmed no retry, post chamado 1 vez', async () => {
    let n = 0
    const fake = fakeLinkedInOfficial({
      createPost: async () => {
        n++
        throw new Error('socket hang up')
      },
    })
    const s = await li({ format: 'text', official: { li: fake } })
    await expect(publishCard(s.deps, data(s))).rejects.toThrow()
    await publishCard(s.deps, data(s))
    expect(n).toBe(1)
    expect((await cardRow(s.cardId)).publish_error_code).toBe('publish_unconfirmed')
  })
})

describe('linkPublishedCards', () => {
  async function published(textPrefix: string, minutesAgo = 0, platform: 'instagram' | 'linkedin' = 'linkedin') {
    const s = await li({ format: 'text' })
    await adminSql`
      update pipeline_card set publish_status = 'published', status = 'published',
        published_at = now() - make_interval(mins => ${minutesAgo}),
        publish_state = ${adminSql.json({ textPrefix } as never)}, platform = ${platform}
      where id = ${s.cardId}`
    return s
  }
  const post = (caption: string, postedAt: Date): Post => ({
    externalId: `act-${Math.random()}`,
    ownerHandle: 'gabriel-li',
    format: 'text',
    url: 'https://www.linkedin.com/feed/update/urn:li:activity:1/',
    thumbnailUrl: null,
    caption,
    postedAt,
    durationSeconds: null,
    isPinned: false,
    views: null,
    likes: 1,
    comments: 0,
    shares: 0,
    platformData: {},
    media: { videoUrl: null, slideUrls: [] },
  })
  const sync = async (s: Awaited<ReturnType<typeof published>>, p: Post) => {
    const jobId = await newJob(s.u, s.accountId, 'sync_account')
    await upsertPosts(testSql(), { companyId: s.u.companyId, accountId: s.accountId, platform: 'linkedin', jobId, posts: [p], capturedAt: new Date() })
  }

  it('liga pelo texto e pela janela', async () => {
    const text = 'Gancho\n\nCorpo   longo'
    const s = await published(textPrefixOf(text), 5)
    await sync(s, post('Gancho Corpo longo', new Date()))
    expect((await cardRow(s.cardId)).published_post_id).not.toBeNull()
  })

  it('fora da janela, texto diferente ou outra rede não liga', async () => {
    const late = await published(textPrefixOf('Mesmo texto'), 0)
    await sync(late, post('Mesmo texto', new Date(Date.now() + 2 * 3600e3)))
    expect((await cardRow(late.cardId)).published_post_id).toBeNull()
    const other = await published(textPrefixOf('Um texto'), 0)
    await sync(other, post('Outro texto', new Date()))
    expect((await cardRow(other.cardId)).published_post_id).toBeNull()
  })
})
