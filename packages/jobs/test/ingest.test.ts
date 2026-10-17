import { desc, eq } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { schema } from '@repo/db'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { INGEST_POST_LIMIT } from '../src/config.js'
import { ingestAccount } from '../src/handlers/ingest-account.js'
import { incrementProgress } from '../src/store/jobs.js'
import { endTestSql, testSql, FIXED_NOW, fakeDeps, fakeInstagram, fakeSource, fixtureLiPosts, fixtureLiProfile, fixturePosts, fixtureProfile } from './fakes.js'
import { created, db, getAccount, getJob, insertAccount, newCompany, newJob, postsOf, snapshotsOf } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

const snapshotsOfAccountDesc = (accountId: string) =>
  db()
    .select()
    .from(schema.accountSnapshot)
    .where(eq(schema.accountSnapshot.accountId, accountId))
    .orderBy(desc(schema.accountSnapshot.capturedAt))

async function scenario() {
  const u = await newCompany()
  const accountId = await insertAccount(u)
  const jobId = await newJob(u, accountId)
  return { ...u, accountId, jobId }
}

describe('ingestAccount', () => {
  it('usa o adaptador da rede da conta', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u, { platform: 'linkedin', handle: 'fulana' })
    const jobId = await newJob(u, accountId)
    const post = { ...fixturePosts()[0]!, format: 'text' as const, externalId: 'urn:li:activity:1' }
    const linkedin = fakeSource('linkedin', { posts: [post] })
    const deps = fakeDeps({ linkedin })
    await ingestAccount(deps, { accountId, companyId: u.companyId, jobId })

    const posts = await postsOf(u.companyId, accountId)
    expect(posts).toHaveLength(1)
    expect(posts[0]!.platform).toBe('linkedin')
    expect(linkedin.calls.fetchPosts[0]!.handle).toBe('fulana')
    expect(deps.instagram.calls.fetchPosts).toEqual([])
    expect(deps.instagram.calls.fetchProfile).toEqual([])
  })

  it('coleta de ponta a ponta de conta LinkedIn', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u, { platform: 'linkedin', handle: 'maria-silva' })
    const jobId = await newJob(u, accountId)
    const li = fakeSource('linkedin', { profile: fixtureLiProfile(), posts: await fixtureLiPosts() })
    const deps = fakeDeps({ linkedin: li })
    await ingestAccount(deps, { accountId, companyId: u.companyId, jobId })

    const posts = await postsOf(u.companyId, accountId)
    expect(posts).toHaveLength(4)
    expect(posts.map((p) => p.format).sort()).toEqual(['document', 'image', 'text', 'video'])
    expect(posts.every((p) => p.platform === 'linkedin')).toBe(true)
    expect(deps.enqueued.filter((c) => c.queue === 'analyze_post')).toHaveLength(4)
    expect(await getJob(jobId)).toMatchObject({ status: 'running', total: 4 })
  })

  it('grava platform_data do post e do perfil', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u, { platform: 'linkedin', handle: 'fulana' })
    const jobId = await newJob(u, accountId)
    const post = {
      ...fixturePosts()[0]!,
      format: 'text' as const,
      externalId: 'urn:li:activity:2',
      platformData: { reactions: { LIKE: 3 } },
    }
    const profile = { ...fixtureProfile(), handle: 'fulana', platformData: { experience: [{ title: 'CEO' }] } }
    const linkedin = fakeSource('linkedin', { posts: [post], profile })
    await ingestAccount(fakeDeps({ linkedin }), { accountId, companyId: u.companyId, jobId })

    const [row] = await postsOf(u.companyId, accountId)
    expect(row!.platformData).toEqual({ reactions: { LIKE: 3 } })
    expect((await getAccount(accountId)).platformData).toEqual({ experience: [{ title: 'CEO' }] })
    const snaps = await snapshotsOfAccountDesc(accountId)
    expect(snaps[0]!.platformData).toEqual({ experience: [{ title: 'CEO' }] })
  })

  it('ingest grava snapshot da conta, posts com first_job_id e um snapshot por post', async () => {
    const s = await scenario()
    const deps = fakeDeps()
    await ingestAccount(deps, { accountId: s.accountId, companyId: s.companyId, jobId: s.jobId })

    expect(deps.instagram.calls.fetchProfile).toEqual(['ogabarbosa'])
    expect(deps.instagram.calls.fetchPosts).toEqual([{ handle: 'ogabarbosa', limit: INGEST_POST_LIMIT }])

    const profile = fixtureProfile()
    const snaps = await db()
      .select()
      .from(schema.accountSnapshot)
      .where(eq(schema.accountSnapshot.accountId, s.accountId))
    expect(snaps).toHaveLength(1)
    expect(snaps[0]).toMatchObject({
      companyId: s.companyId,
      capturedAt: FIXED_NOW,
      followers: profile.followers,
      following: profile.following,
      postCount: profile.postCount,
      bio: profile.bio,
    })

    const account = await getAccount(s.accountId)
    expect(account).toMatchObject({
      externalId: profile.externalId,
      displayName: profile.displayName,
      lastSyncedAt: FIXED_NOW,
      status: 'active',
    })

    const fx = fixturePosts()
    const posts = await postsOf(s.companyId, s.accountId)
    expect(posts).toHaveLength(fx.length)
    for (const p of posts) {
      const src = fx.find((f) => f.externalId === p.externalId)!
      expect(p).toMatchObject({
        firstJobId: s.jobId,
        format: src.format,
        url: src.url,
        caption: src.caption,
        postedAt: src.postedAt,
        views: src.views,
        likes: src.likes,
        comments: src.comments,
        metricsUpdatedAt: FIXED_NOW,
        analysisStatus: 'pending',
      })
      const ps = await snapshotsOf(p.id)
      expect(ps).toHaveLength(1)
      expect(ps[0]).toMatchObject({ capturedAt: FIXED_NOW, views: src.views, likes: src.likes, comments: src.comments })
    }

    const job = await getJob(s.jobId)
    expect(job).toMatchObject({ status: 'running', total: fx.length, progress: 0 })
    expect(job.startedAt).toBeInstanceOf(Date)
    expect(job.finishedAt).toBeNull()
  })

  it('ingest enfileira analyze_post só para posts novos, com media no payload', async () => {
    const s = await scenario()
    const fx = fixturePosts()

    // Um ingest anterior já trouxe os 3 primeiros posts.
    const earlierJob = await newJob(s, s.accountId)
    await ingestAccount(fakeDeps({ instagram: fakeInstagram({ posts: fx.slice(0, 3) }) }), {
      accountId: s.accountId,
      companyId: s.companyId,
      jobId: earlierJob,
    })

    const deps = fakeDeps()
    await ingestAccount(deps, { accountId: s.accountId, companyId: s.companyId, jobId: s.jobId })

    const posts = await postsOf(s.companyId, s.accountId)
    const idByExternal = new Map(posts.map((p) => [p.externalId, p.id]))
    const expected = fx.slice(3).map((p) => ({
      queue: 'analyze_post',
      data: { postId: idByExternal.get(p.externalId), companyId: s.companyId, jobId: s.jobId, media: p.media },
    }))
    expect(deps.enqueued).toHaveLength(7)
    expect(deps.enqueued).toEqual(expect.arrayContaining(expected))
    expect(deps.enqueued.some((c) => c.data.media.videoUrl)).toBe(true)

    expect(await getJob(s.jobId)).toMatchObject({ status: 'running', total: 7 })
  })

  it('ingest de perfil inexistente → account not_found, job failed, não lança', async () => {
    const s = await scenario()
    const deps = fakeDeps({ instagram: fakeInstagram({ profile: null }) })
    await expect(
      ingestAccount(deps, { accountId: s.accountId, companyId: s.companyId, jobId: s.jobId }),
    ).resolves.toBeUndefined()

    expect((await getAccount(s.accountId)).status).toBe('not_found')
    const job = await getJob(s.jobId)
    expect(job).toMatchObject({ status: 'failed', error: 'not_found' })
    expect(job.finishedAt).toBeInstanceOf(Date)
    expect(deps.instagram.calls.fetchPosts).toEqual([])
    expect(deps.enqueued).toEqual([])
    expect(await postsOf(s.companyId, s.accountId)).toEqual([])
  })

  it('ingest de conta sem posts → job succeeded com total 0', async () => {
    const s = await scenario()
    const deps = fakeDeps({ instagram: fakeInstagram({ posts: [] }) })
    await ingestAccount(deps, { accountId: s.accountId, companyId: s.companyId, jobId: s.jobId })

    const job = await getJob(s.jobId)
    expect(job).toMatchObject({ status: 'succeeded', total: 0, progress: 0 })
    expect(job.startedAt).toBeInstanceOf(Date)
    expect(job.finishedAt).toBeInstanceOf(Date)
    expect(deps.enqueued).toEqual([])
    const snaps = await db()
      .select()
      .from(schema.accountSnapshot)
      .where(eq(schema.accountSnapshot.accountId, s.accountId))
    expect(snaps).toHaveLength(1)
  })

  it('ingest repetido não duplica post, mantém first_job_id e acrescenta snapshot', async () => {
    const s = await scenario()
    await ingestAccount(fakeDeps(), { accountId: s.accountId, companyId: s.companyId, jobId: s.jobId })

    const later = new Date(FIXED_NOW.getTime() + 24 * 3600 * 1000)
    const bumped = fixturePosts().map((p) => ({ ...p, views: (p.views ?? 0) + 100 }))
    const secondJob = await newJob(s, s.accountId)
    const deps = fakeDeps({ instagram: fakeInstagram({ posts: bumped }), now: () => later })
    await ingestAccount(deps, { accountId: s.accountId, companyId: s.companyId, jobId: secondJob })

    const posts = await postsOf(s.companyId, s.accountId)
    expect(posts).toHaveLength(bumped.length)
    for (const p of posts) {
      const src = bumped.find((b) => b.externalId === p.externalId)!
      expect(p.firstJobId).toBe(s.jobId)
      expect(p.views).toBe(src.views)
      expect(p.metricsUpdatedAt).toEqual(later)
      const ps = (await snapshotsOf(p.id)).sort((a, b) => +a.capturedAt - +b.capturedAt)
      expect(ps.map((x) => x.capturedAt)).toEqual([FIXED_NOW, later])
      expect(ps[1]!.views).toBe(src.views)
    }
    expect(deps.enqueued).toEqual([])
    expect(await getJob(secondJob)).toMatchObject({ status: 'succeeded', total: 0 })
    expect((await getAccount(s.accountId)).lastSyncedAt).toEqual(later)
  })

  it('retry do mesmo job reenfileira os posts que ele mesmo inseriu', async () => {
    const s = await scenario()
    let calls = 0
    const failing = fakeDeps({
      enqueue: async () => {
        if (++calls === 2) throw new Error('fila fora do ar')
      },
    })
    await expect(
      ingestAccount(failing, { accountId: s.accountId, companyId: s.companyId, jobId: s.jobId }),
    ).rejects.toThrow('fila fora do ar')

    // A análise do post enfileirado na 1ª tentativa já avançou o job.
    await incrementProgress(testSql(), s.jobId)
    expect((await getJob(s.jobId)).progress).toBe(1)

    const retry = fakeDeps()
    await ingestAccount(retry, { accountId: s.accountId, companyId: s.companyId, jobId: s.jobId })
    expect(retry.enqueued).toHaveLength(fixturePosts().length)
    expect(await getJob(s.jobId)).toMatchObject({ status: 'running', total: fixturePosts().length, progress: 0 })
  })

  it('perfil encontrado reativa conta not_found, mas não despausa conta paused', async () => {
    const u = await newCompany()
    const lost = await insertAccount(u, { kind: 'rival', handle: 'voltou', status: 'not_found' })
    const paused = await insertAccount(u, { kind: 'rival', handle: 'pausada', status: 'paused' })
    await ingestAccount(fakeDeps(), { accountId: lost, companyId: u.companyId, jobId: await newJob(u, lost) })
    await ingestAccount(fakeDeps({ instagram: fakeInstagram({ posts: [] }) }), {
      accountId: paused,
      companyId: u.companyId,
      jobId: await newJob(u, paused),
    })
    expect((await getAccount(lost)).status).toBe('active')
    expect((await getAccount(paused)).status).toBe('paused')
  })

  it('métrica nula no re-fetch mantém o último valor conhecido; o snapshot grava o nulo', async () => {
    const s = await scenario()
    const [first] = fixturePosts().filter((p) => p.likes !== null && p.views !== null)
    await ingestAccount(fakeDeps({ instagram: fakeInstagram({ posts: [first!] }) }), {
      accountId: s.accountId,
      companyId: s.companyId,
      jobId: s.jobId,
    })

    const later = new Date(FIXED_NOW.getTime() + 24 * 3600 * 1000)
    const hidden = { ...first!, likes: null, views: first!.views! + 5 }
    await ingestAccount(fakeDeps({ instagram: fakeInstagram({ posts: [hidden] }), now: () => later }), {
      accountId: s.accountId,
      companyId: s.companyId,
      jobId: await newJob(s, s.accountId),
    })

    const [p] = await postsOf(s.companyId, s.accountId)
    expect(p).toMatchObject({ likes: first!.likes, views: hidden.views, metricsUpdatedAt: later })
    const snaps = (await snapshotsOf(p!.id)).sort((a, b) => +a.capturedAt - +b.capturedAt)
    expect(snaps.map((x) => x.likes)).toEqual([first!.likes, null])
  })
})
