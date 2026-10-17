import { eq } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { schema } from '@repo/db'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { analyzeUrl } from '../src/handlers/analyze-url.js'
import { endTestSql, fakeDeps, fakeInstagram, fakeSource, fixturePosts } from './fakes.js'
import { created, db, getJob, insertAccount, newCompany, newJob, postsOf, snapshotsOf } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

async function scenario() {
  const u = await newCompany()
  const jobId = await newJob(u, undefined as never, 'analyze_url')
  const data = {
    companyId: u.companyId,
    jobId,
    url: 'https://www.instagram.com/reel/abc/',
    platform: 'instagram' as const,
    createdBy: u.userId,
    origin: 'mcp' as const,
    originDetail: 'chatgpt',
  }
  return { ...u, jobId, data }
}

const accountsOf = (companyId: string) =>
  db().select().from(schema.account).where(eq(schema.account.companyId, companyId))

describe('analyzeUrl', () => {
  it('payload legado sem platform cai em instagram', async () => {
    const s = await scenario()
    const post = fixturePosts()[0]!
    const deps = fakeDeps({ instagram: fakeInstagram({ post }) })
    const { platform: _omit, ...legacy } = s.data
    await analyzeUrl(deps, legacy as typeof s.data)

    const accounts = await accountsOf(s.companyId)
    expect(accounts).toHaveLength(1)
    expect(accounts[0]).toMatchObject({ platform: 'instagram', kind: 'reference' })
    expect(deps.enqueued.map((e) => e.queue)).toEqual(['analyze_post'])
  })

  it('referência criada na rede do job', async () => {
    const s = await scenario()
    const post = { ...fixturePosts()[0]!, format: 'text' as const, ownerHandle: 'Fulana' }
    const deps = fakeDeps({ linkedin: fakeSource('linkedin', { post }) })
    await analyzeUrl(deps, { ...s.data, platform: 'linkedin' })

    const accounts = await accountsOf(s.companyId)
    expect(accounts).toHaveLength(1)
    expect(accounts[0]).toMatchObject({ platform: 'linkedin', kind: 'reference', creatorId: null, handle: 'fulana' })
    const posts = await postsOf(s.companyId, accounts[0]!.id)
    expect(posts[0]!.platform).toBe('linkedin')
    expect(deps.instagram.calls.fetchPosts).toEqual([])
  })

  it('link de autor desconhecido cria conta reference e enfileira análise', async () => {
    const s = await scenario()
    const post = fixturePosts()[0]!
    const deps = fakeDeps({ instagram: fakeInstagram({ post }) })
    await analyzeUrl(deps, s.data)

    const accounts = await accountsOf(s.companyId)
    expect(accounts).toHaveLength(1)
    expect(accounts[0]).toMatchObject({
      kind: 'reference',
      platform: 'instagram',
      handle: post.ownerHandle.toLowerCase(),
      origin: 'mcp',
      originDetail: 'chatgpt',
      createdBy: s.userId,
    })
    const posts = await postsOf(s.companyId, accounts[0]!.id)
    expect(posts).toHaveLength(1)
    expect(posts[0]!.firstJobId).toBe(s.jobId)
    expect(await snapshotsOf(posts[0]!.id)).toHaveLength(1)

    const job = await getJob(s.jobId)
    expect(job).toMatchObject({ status: 'running', total: 1, progress: 0, accountId: accounts[0]!.id })
    expect(deps.enqueued).toEqual([
      {
        queue: 'analyze_post',
        data: { postId: posts[0]!.id, companyId: s.companyId, jobId: s.jobId, media: post.media },
      },
    ])
  })

  it('link de post de um rival já cadastrado usa a conta do rival', async () => {
    const s = await scenario()
    const post = fixturePosts()[0]!
    const rivalId = await insertAccount(s, { handle: post.ownerHandle.toLowerCase(), kind: 'rival' })
    const deps = fakeDeps({ instagram: fakeInstagram({ post }) })
    await analyzeUrl(deps, s.data)

    expect(await accountsOf(s.companyId)).toHaveLength(1)
    expect(await postsOf(s.companyId, rivalId)).toHaveLength(1)
    expect((await getJob(s.jobId)).accountId).toBe(rivalId)
    expect(deps.enqueued).toHaveLength(1)
  })

  it('post já analisado não reanalisa e o job fecha com total 0', async () => {
    const s = await scenario()
    const post = fixturePosts()[0]!
    await analyzeUrl(fakeDeps({ instagram: fakeInstagram({ post }) }), s.data)
    const [row] = await db().select().from(schema.post).where(eq(schema.post.companyId, s.companyId))
    await db().update(schema.post).set({ analysisStatus: 'done' }).where(eq(schema.post.id, row!.id))

    const job2 = await newJob(s, undefined as never, 'analyze_url')
    const deps = fakeDeps({ instagram: fakeInstagram({ post: { ...post, likes: 999 } }) })
    await analyzeUrl(deps, { ...s.data, jobId: job2 })

    expect(deps.enqueued).toEqual([])
    expect(await getJob(job2)).toMatchObject({ status: 'succeeded', total: 0 })
    expect(await accountsOf(s.companyId)).toHaveLength(1)
    const posts = await db().select().from(schema.post).where(eq(schema.post.companyId, s.companyId))
    expect(posts).toHaveLength(1)
    expect(posts[0]!.likes).toBe(999)
    expect(await snapshotsOf(row!.id)).toHaveLength(2)
  })

  it('post existente ainda não analisado é reenfileirado', async () => {
    const s = await scenario()
    const post = fixturePosts()[0]!
    await analyzeUrl(fakeDeps({ instagram: fakeInstagram({ post }) }), s.data)
    const [row] = await db().select().from(schema.post).where(eq(schema.post.companyId, s.companyId))
    await db().update(schema.post).set({ analysisStatus: 'failed' }).where(eq(schema.post.id, row!.id))

    const job2 = await newJob(s, undefined as never, 'analyze_url')
    const deps = fakeDeps({ instagram: fakeInstagram({ post }) })
    await analyzeUrl(deps, { ...s.data, jobId: job2 })

    expect(await getJob(job2)).toMatchObject({ status: 'running', total: 1 })
    expect(deps.enqueued).toHaveLength(1)
    expect(deps.enqueued[0]!.data).toMatchObject({ postId: row!.id, jobId: job2 })
  })

  it('post apagado → job failed not_found, não lança', async () => {
    const s = await scenario()
    const deps = fakeDeps({ instagram: fakeInstagram({ post: null }) })
    await expect(analyzeUrl(deps, s.data)).resolves.toBeUndefined()
    expect(await getJob(s.jobId)).toMatchObject({ status: 'failed', error: 'not_found' })
    expect(await accountsOf(s.companyId)).toHaveLength(0)
    expect(deps.enqueued).toEqual([])
  })

  it('duas análises simultâneas de autor desconhecido criam uma só conta', async () => {
    const s = await scenario()
    const job2 = await newJob(s, undefined as never, 'analyze_url')
    const post = fixturePosts()[0]!
    const other = { ...post, externalId: 'OTHER1' }
    await Promise.all([
      analyzeUrl(fakeDeps({ instagram: fakeInstagram({ post }) }), s.data),
      analyzeUrl(fakeDeps({ instagram: fakeInstagram({ post: other }) }), { ...s.data, jobId: job2 }),
    ])
    expect(await accountsOf(s.companyId)).toHaveLength(1)
    const [a] = await accountsOf(s.companyId)
    expect(await postsOf(s.companyId, a!.id)).toHaveLength(2)
  })

  it('erro do Apify propaga para o retry', async () => {
    const s = await scenario()
    const instagram = fakeInstagram()
    instagram.fetchPost = async () => {
      throw new Error('apify run failed')
    }
    await expect(analyzeUrl(fakeDeps({ instagram }), s.data)).rejects.toThrow('apify run failed')
  })
})

