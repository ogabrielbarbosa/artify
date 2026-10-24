import { eq } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { schema } from '@repo/db'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { INGEST_POST_LIMIT, SYNC_WINDOW_DAYS } from '../src/config.js'
import { dailyProfiles, dailySync } from '../src/handlers/daily.js'
import { ingestAccount } from '../src/handlers/ingest-account.js'
import { syncAccount } from '../src/handlers/sync-account.js'
import { upsertPosts } from '../src/store/posts.js'
import { endTestSql, FIXED_NOW, fakeDeps, fakeInstagram, fixturePosts, testSql } from './fakes.js'
import { created, db, getAccount, getJob, insertAccount, newCompany, newJob, postsOf, snapshotsOf } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

const DAY = 24 * 3600 * 1000

describe('syncAccount', () => {
  it('sync ignora posts fora da janela de 30 dias', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const ingestJob = await newJob(u, accountId)
    await ingestAccount(fakeDeps(), { accountId, companyId: u.companyId, jobId: ingestJob })

    // Fixtures vão de 2026-10-02 a 2026-10-11; com now = 2026-11-05 12:00 a janela começa em 2026-10-06 12:00.
    const now = new Date('2026-11-05T12:00:00.000Z')
    const windowStart = new Date(now.getTime() - SYNC_WINDOW_DAYS * DAY)
    const base = fixturePosts()[0]!
    const freshNew = { ...base, externalId: 'SYNCNEW01', postedAt: new Date(now.getTime() - DAY) }
    const oldNew = { ...base, externalId: 'SYNCOLD01', postedAt: new Date(windowStart.getTime() - DAY) }
    const served = [freshNew, ...fixturePosts(), oldNew]

    const syncJob = await newJob(u, accountId, 'sync_account')
    const deps = fakeDeps({ instagram: fakeInstagram({ posts: served }), now: () => now })
    await syncAccount(deps, { accountId, companyId: u.companyId, jobId: syncJob })

    expect(deps.instagram.calls.fetchPosts).toEqual([
      { handle: 'ogabarbosa', limit: INGEST_POST_LIMIT, newerThan: windowStart },
    ])

    const posts = await postsOf(u.companyId, accountId)
    expect(posts.map((p) => p.externalId)).not.toContain('SYNCOLD01')
    expect(posts).toHaveLength(fixturePosts().length + 1)

    for (const p of posts) {
      const snaps = await snapshotsOf(p.id)
      const inWindow = p.postedAt! >= windowStart
      if (p.externalId === 'SYNCNEW01') {
        expect(snaps.map((s) => s.capturedAt)).toEqual([now])
        expect(p.firstJobId).toBe(syncJob)
      } else if (inWindow) {
        expect(snaps.map((s) => s.capturedAt).sort((a, b) => +a - +b)).toEqual([FIXED_NOW, now])
        expect(p.metricsUpdatedAt).toEqual(now)
      } else {
        expect(snaps.map((s) => s.capturedAt)).toEqual([FIXED_NOW])
        expect(p.metricsUpdatedAt).toEqual(FIXED_NOW)
      }
    }
    // A fixture tem posts dos dois lados da janela.
    expect(posts.filter((p) => p.postedAt! < windowStart).length).toBeGreaterThan(0)

    const newId = posts.find((p) => p.externalId === 'SYNCNEW01')!.id
    expect(deps.enqueued).toEqual([
      {
        queue: 'analyze_post',
        data: { postId: newId, companyId: u.companyId, jobId: syncJob, media: freshNew.media },
      },
    ])
    expect(await getJob(syncJob)).toMatchObject({ status: 'running', total: 1 })

    // Sync só de posts: sem perfil, sem snapshot novo, sem mexer em lastSyncedAt.
    expect(deps.instagram.calls.fetchProfile).toEqual([])
    const snaps = await db()
      .select()
      .from(schema.accountSnapshot)
      .where(eq(schema.accountSnapshot.accountId, accountId))
    expect(snaps).toHaveLength(1)
    expect((await getAccount(accountId)).lastSyncedAt).toEqual(FIXED_NOW)
  })

  it('sync de conta removida → job failed account_deleted, sem buscar posts', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u, { kind: 'rival', handle: 'rival_removido' })
    const jobId = await newJob(u, accountId, 'sync_account')
    await db().delete(schema.account).where(eq(schema.account.id, accountId))
    const deps = fakeDeps()
    await expect(syncAccount(deps, { accountId, companyId: u.companyId, jobId })).resolves.toBeUndefined()
    expect(await getJob(jobId)).toMatchObject({ status: 'failed', error: 'account_deleted' })
    expect(deps.instagram.calls.fetchPosts).toEqual([])
  })
})

describe('oficial vence o Apify (C2)', () => {
  /** Ingestão + post do fixture com métricas oficiais de `hoursAgo` horas atrás; depois o sync do Apify com views 4200. */
  async function scenario(hoursAgo: number | null) {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const ingestJob = await newJob(u, accountId)
    await ingestAccount(fakeDeps(), { accountId, companyId: u.companyId, jobId: ingestJob })
    const base = fixturePosts()[0]!
    const [post] = (await postsOf(u.companyId, accountId)).filter((p) => p.externalId === base.externalId)
    const now = new Date(FIXED_NOW.getTime() + 2 * DAY)
    const officialAt = hoursAgo === null ? null : new Date(now.getTime() - hoursAgo * 3600_000)
    await adminSql`
      update post set views = 5000, official_metrics_at = ${officialAt}, metrics_updated_at = ${officialAt ?? FIXED_NOW}
      where id = ${post!.id}`
    const served = [{ ...base, views: 4200 }]
    const syncJob = await newJob(u, accountId, 'sync_account')
    await syncAccount(fakeDeps({ instagram: fakeInstagram({ posts: served }), now: () => now }), {
      accountId,
      companyId: u.companyId,
      jobId: syncJob,
    })
    const [after] = await adminSql<{ views: number; metrics_updated_at: Date }[]>`
      select views, metrics_updated_at from post where id = ${post!.id}`
    const snaps = await adminSql<{ views: number; source: string }[]>`
      select views, source from post_snapshot where post_id = ${post!.id} and captured_at = ${now}`
    return { after: after!, snaps, now, officialAt }
  }

  it('oficial com menos de 72h segura as métricas; o snapshot do Apify é gravado', async () => {
    const { after, snaps, officialAt } = await scenario(10)
    expect(after.views).toBe(5000)
    expect(after.metrics_updated_at).toEqual(officialAt)
    expect(snaps).toEqual([{ views: 4200, source: 'apify' }])
  })

  it('oficial com mais de 72h: o Apify volta a valer', async () => {
    const { after, snaps, now } = await scenario(73)
    expect(after.views).toBe(4200)
    expect(after.metrics_updated_at).toEqual(now)
    expect(snaps).toEqual([{ views: 4200, source: 'apify' }])
  })

  it('sem oficial: como antes', async () => {
    const { after, now } = await scenario(null)
    expect(after.views).toBe(4200)
    expect(after.metrics_updated_at).toEqual(now)
  })
})

describe('dailySync', () => {
  it('dailySync enfileira só own/rival active, com origin automation/daily_sync', async () => {
    const u = await newCompany()
    const own = await insertAccount(u, { kind: 'own', handle: 'dono' })
    const rival = await insertAccount(u, { kind: 'rival', handle: 'rival_ativo' })
    await insertAccount(u, { kind: 'reference', handle: 'referencia' })
    await insertAccount(u, { kind: 'rival', handle: 'rival_sumido', status: 'not_found' })
    await insertAccount(u, { kind: 'rival', handle: 'rival_pausado', status: 'paused' })

    const deps = fakeDeps()
    await dailySync(deps)

    const jobs = await db().select().from(schema.job).where(eq(schema.job.companyId, u.companyId))
    expect(jobs.map((j) => j.accountId).sort()).toEqual([own, rival].sort())
    for (const j of jobs) {
      expect(j).toMatchObject({
        kind: 'sync_account',
        status: 'queued',
        origin: 'automation',
        originDetail: 'daily_sync',
        createdBy: null,
      })
    }

    const mine = deps.enqueued.filter((c) => c.data.companyId === u.companyId)
    expect(mine).toHaveLength(2)
    for (const j of jobs) {
      expect(mine).toContainEqual({
        queue: 'sync_account',
        data: { accountId: j.accountId, companyId: u.companyId, jobId: j.id },
      })
    }
  })
})

describe('dailyProfiles', () => {
  it('enfileira sync_profile de toda conta active (own/rival/reference), não das pausadas', async () => {
    const u = await newCompany()
    const own = await insertAccount(u, { kind: 'own', handle: 'dp_dono' })
    const rival = await insertAccount(u, { kind: 'rival', handle: 'dp_rival' })
    const ref = await insertAccount(u, { kind: 'reference', handle: 'dp_ref' })
    await insertAccount(u, { kind: 'rival', handle: 'dp_pausado', status: 'paused' })

    const deps = fakeDeps()
    await dailyProfiles(deps)

    const jobs = await db().select().from(schema.job).where(eq(schema.job.companyId, u.companyId))
    expect(jobs.map((j) => j.accountId).sort()).toEqual([own, rival, ref].sort())
    for (const j of jobs) {
      expect(j).toMatchObject({
        kind: 'sync_profile',
        status: 'queued',
        origin: 'automation',
        originDetail: 'daily_profiles',
        createdBy: null,
      })
    }
    const mine = deps.enqueued.filter((c) => c.data.companyId === u.companyId)
    expect(mine).toHaveLength(3)
    for (const c of mine) expect(c.queue).toBe('sync_profile')
  })
})

describe('upsertPosts com source official_basic (F)', () => {
  async function seeded() {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const jobId = await newJob(u, accountId)
    const base = { ...fixturePosts()[0]!, externalId: `FSRC${Date.now().toString(36)}`, views: 100, likes: 10 }
    await upsertPosts(testSql(), { companyId: u.companyId, accountId, platform: 'instagram', jobId, posts: [base], capturedAt: FIXED_NOW })
    const [post] = (await postsOf(u.companyId, accountId)).filter((p) => p.externalId === base.externalId)
    return { u, accountId, jobId, base, postId: post!.id }
  }

  it('grava snapshot official_basic, vence um oficial recente e não mexe em official_metrics_at (é do C2)', async () => {
    const { u, accountId, jobId, base, postId } = await seeded()
    const recent = new Date(FIXED_NOW.getTime() + DAY - 3600_000)
    await adminSql`update post set official_metrics_at = ${recent}, platform_data = '{"a":1}'::jsonb where id = ${postId}`
    const at = new Date(FIXED_NOW.getTime() + DAY)
    await upsertPosts(testSql(), {
      companyId: u.companyId,
      accountId,
      platform: 'instagram',
      jobId,
      posts: [{ ...base, views: 900, likes: null, platformData: { source: 'official', ig_media_id: 'm1' } }],
      capturedAt: at,
      source: 'official_basic',
    })
    const [row] = await adminSql<{ views: number; likes: number; official_metrics_at: Date; platform_data: any }[]>`
      select views, likes, official_metrics_at, platform_data from post where id = ${postId}`
    expect(row!.views).toBe(900)
    expect(row!.likes).toBe(10)
    expect(row!.official_metrics_at).toEqual(recent)
    expect(row!.platform_data).toEqual({ a: 1, source: 'official', ig_media_id: 'm1' })
    const snaps = await adminSql<{ source: string; views: number }[]>`
      select source, views from post_snapshot where post_id = ${postId} and captured_at = ${at}`
    expect(snaps).toEqual([{ source: 'official_basic', views: 900 }])
  })

  it('o oficial não apaga a duração nem o fixado que o Apify trouxe', async () => {
    const { u, accountId, jobId, base, postId } = await seeded()
    await adminSql`update post set duration_seconds = 42, is_pinned = true where id = ${postId}`
    await upsertPosts(testSql(), {
      companyId: u.companyId, accountId, platform: 'instagram', jobId,
      posts: [{ ...base, durationSeconds: null, isPinned: false, platformData: { source: 'official', ig_media_id: 'm1' } }],
      capturedAt: new Date(FIXED_NOW.getTime() + DAY), source: 'official_basic',
    })
    const [row] = await adminSql<{ duration_seconds: string; is_pinned: boolean }[]>`select duration_seconds, is_pinned from post where id = ${postId}`
    expect(Number(row!.duration_seconds)).toBe(42)
    expect(row!.is_pinned).toBe(true)
  })

  it('o Apify depois do oficial mantém o ig_media_id (merge do platform_data)', async () => {
    const { u, accountId, jobId, base, postId } = await seeded()
    await adminSql`update post set platform_data = '{"source":"official","ig_media_id":"m1"}'::jsonb where id = ${postId}`
    await upsertPosts(testSql(), {
      companyId: u.companyId, accountId, platform: 'instagram', jobId,
      posts: [{ ...base, platformData: { extra: 1 } }], capturedAt: new Date(FIXED_NOW.getTime() + DAY),
    })
    const [row] = await adminSql<{ platform_data: any }[]>`select platform_data from post where id = ${postId}`
    expect(row!.platform_data).toEqual({ source: 'official', ig_media_id: 'm1', extra: 1 })
  })

  it('post novo pelo oficial nasce sem official_metrics_at (só o C2 grava)', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const jobId = await newJob(u, accountId)
    const p = { ...fixturePosts()[0]!, externalId: `FNEW${Date.now().toString(36)}` }
    const [r] = await upsertPosts(testSql(), {
      companyId: u.companyId, accountId, platform: 'instagram', jobId, posts: [p], capturedAt: FIXED_NOW, source: 'official_basic',
    })
    const [row] = await adminSql<{ official_metrics_at: Date | null }[]>`select official_metrics_at from post where id = ${r!.postId}`
    expect(row!.official_metrics_at).toBeNull()
  })
})
