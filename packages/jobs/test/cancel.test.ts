import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { PgBoss } from 'pg-boss'
import { adminSql, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import type { IgMedia } from '@repo/integrations'
import { createBoss, createQueues } from '../src/boss.js'
import { cancelJob } from '../src/cancel.js'
import { COMMENTS_SCOPE } from '../src/config.js'
import { analyzePost } from '../src/handlers/analyze-post.js'
import { analyzeUrl } from '../src/handlers/analyze-url.js'
import { collectComments } from '../src/handlers/collect-comments.js'
import { researchDay } from '../src/handlers/research.js'
import { syncProfile } from '../src/handlers/sync-profile.js'
import { createJob, failJob, finishJob, incrementProgress, markJobRunning, startJob } from '../src/store/jobs.js'
import { upsertPosts } from '../src/store/posts.js'
import { callsTo, fakeConnections, fakeInstagramOfficial, useTestKeys } from './fakes-official.js'
import { endTestSql, FIXED_NOW, fakeAI, fakeDeps, fixturePosts, testSql } from './fakes.js'
import { created, getJob, insertAccount, newCompany, newJob, postsOf } from './helpers.js'
import { insertConnection } from './publish-helpers.js'

// I — cancelar coletas: a linha de `job`, o pg-boss e os checkpoints dos handlers.

useTestKeys()

const SCHEMA = `pgboss_test_${randomBytes(4).toString('hex')}`
let boss: PgBoss

beforeAll(async () => {
  boss = createBoss(databaseUrl, { schema: SCHEMA, max: 2 })
  boss.on('error', (err) => console.error(err))
  await boss.start()
  await createQueues(boss)
})

afterAll(async () => {
  await boss.stop({ graceful: false })
  await adminSql.unsafe(`drop schema if exists ${SCHEMA} cascade`)
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

async function canceledScenario(kind: Parameters<typeof newJob>[2] = 'ingest_account') {
  const u = await newCompany()
  const accountId = await insertAccount(u)
  const jobId = await newJob(u, accountId, kind)
  await cancelJob(testSql(), { jobId, canceledBy: u.userId })
  return { ...u, accountId, jobId }
}

describe('transições não reabrem job cancelado', () => {
  it('startJob, markJobRunning, finishJob, failJob e incrementProgress mantêm canceled', async () => {
    const s = await canceledScenario()
    const sql = testSql()
    await startJob(sql, s.jobId, 3)
    await markJobRunning(sql, s.jobId)
    await finishJob(sql, s.jobId)
    await failJob(sql, s.jobId, 'x')
    await incrementProgress(sql, s.jobId)
    expect(await getJob(s.jobId)).toMatchObject({ status: 'canceled', error: null, progress: 0, canceledBy: s.userId })
  })
})

describe('cancelJob', () => {
  it('cancela no pg-boss os analyze_post do job que ainda não começaram, e só os dele', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const jobId = await newJob(u, accountId)
    const other = await newJob(u, accountId)
    const mine = await boss.send('analyze_post', { jobId, postId: 'p1' }, { singletonKey: `${jobId}:p1` })
    const theirs = await boss.send('analyze_post', { jobId: other, postId: 'p2' }, { singletonKey: `${other}:p2` })

    expect(await cancelJob(testSql(), { jobId, canceledBy: u.userId }, { bossSchema: SCHEMA })).toEqual({ canceled: true })
    const states = await adminSql.unsafe<{ id: string; state: string }[]>(
      `select id, state from ${SCHEMA}.job where id = any($1::uuid[])`,
      [[mine, theirs]] as never[],
    )
    const byId = new Map(states.map((r) => [r.id, r.state]))
    expect(byId.get(mine!)).toBe('cancelled')
    expect(byId.get(theirs!)).toBe('created')
    expect((await getJob(jobId)).status).toBe('canceled')
  })

  it('job já fechado → canceled false e nada muda', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const jobId = await newJob(u, accountId)
    await startJob(testSql(), jobId, 0)
    expect(await cancelJob(testSql(), { jobId, canceledBy: u.userId }, { bossSchema: SCHEMA })).toEqual({ canceled: false })
    expect((await getJob(jobId)).status).toBe('succeeded')
  })

  it('sem o schema do pg-boss só cancela a linha', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const jobId = await newJob(u, accountId)
    expect(await cancelJob(testSql(), { jobId, canceledBy: null }, { bossSchema: 'pgboss_nao_existe' })).toEqual({ canceled: true })
  })
})

describe('checkpoints', () => {
  it('analyzePost de job cancelado sai sem chamar a IA e o post fica pending', async () => {
    const s = await canceledScenario()
    const [p] = await upsertPosts(testSql(), {
      companyId: s.companyId,
      accountId: s.accountId,
      platform: 'instagram',
      jobId: s.jobId,
      posts: [fixturePosts()[0]!],
      capturedAt: FIXED_NOW,
    })
    const structured = vi.fn()
    await analyzePost(fakeDeps({ ai: fakeAI({ structured }) }), {
      postId: p!.postId,
      companyId: s.companyId,
      jobId: s.jobId,
      media: p!.post.media,
    })
    expect(structured).not.toHaveBeenCalled()
    const [row] = await postsOf(s.companyId, s.accountId)
    expect(row!.analysisStatus).toBe('pending')
  })

  it('syncProfile cancelado não busca o perfil', async () => {
    const s = await canceledScenario('sync_profile')
    const deps = fakeDeps()
    await syncProfile(deps, { accountId: s.accountId, companyId: s.companyId, jobId: s.jobId })
    expect(deps.instagram.calls.fetchProfile).toEqual([])
    expect((await getJob(s.jobId)).status).toBe('canceled')
  })

  it('analyzeUrl cancelado não busca o post', async () => {
    const u = await newCompany()
    const jobId = await createJob(testSql(), { companyId: u.companyId, kind: 'analyze_url', origin: 'web', originDetail: null, createdBy: u.userId })
    await cancelJob(testSql(), { jobId, canceledBy: u.userId })
    const deps = fakeDeps()
    await analyzeUrl(deps, {
      companyId: u.companyId,
      jobId,
      url: 'https://www.instagram.com/p/x/',
      platform: 'instagram',
      createdBy: u.userId,
      origin: 'web',
      originDetail: null,
    })
    expect(deps.instagram.calls.fetchPost).toEqual([])
  })

  it('collectComments cancelado no meio para o laço', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u, { handle: 'ogabarbosa' })
    await insertConnection(u, accountId, 'instagram', { externalUserId: `1784${Date.now()}`, scopes: [COMMENTS_SCOPE] })
    const [job] = await adminSql<{ id: string }[]>`
      insert into job (company_id, kind, account_id, origin) values (${u.companyId}, 'collect_comments', ${accountId}, 'automation')
      returning id`
    const jobId = job!.id
    const media = (n: number): IgMedia => ({
      id: `m-${n}-${Date.now()}`,
      shortcode: `SC${n}x${Date.now()}`,
      permalink: 'https://www.instagram.com/p/x/',
      timestamp: new Date(FIXED_NOW.getTime() - 86_400_000),
      caption: 'x',
      mediaType: 'VIDEO',
      mediaProductType: 'REELS',
      thumbnailUrl: null,
      mediaUrl: null,
      commentsCount: 3,
    })
    const ig = fakeInstagramOfficial({
      listRecentMedia: async () => [media(1), media(2), media(3)],
      listComments: async () => {
        await cancelJob(testSql(), { jobId, canceledBy: u.userId })
        return []
      },
    })
    const conns = fakeConnections({ ig })
    await collectComments(fakeDeps({ connections: conns.deps }), { jobId, companyId: u.companyId, accountId })
    expect(callsTo(ig, 'listComments')).toHaveLength(1)
    expect(await getJob(jobId)).toMatchObject({ status: 'canceled', progress: 0 })
  })

  it('researchDay cancelado depois do plano não grava research_run', async () => {
    const u = await newCompany()
    await adminSql`update public.company set niche = 'confeitaria' where id = ${u.companyId}`
    const jobId = await createJob(testSql(), {
      companyId: u.companyId,
      kind: 'research_day',
      origin: 'automation',
      originDetail: 'daily_research',
      createdBy: null,
    })
    const plan = JSON.parse(readFileSync(new URL('./fixtures/research-plan.json', import.meta.url), 'utf8'))
    const structured = vi.fn(async () => {
      await cancelJob(testSql(), { jobId, canceledBy: u.userId })
      return plan
    }) as never
    const deps = fakeDeps({ ai: fakeAI({ structured }) })
    await researchDay(deps, { companyId: u.companyId, jobId, origin: 'automation', originDetail: 'daily_research', createdBy: null })
    const runs = await adminSql`select 1 from research_run where company_id = ${u.companyId}`
    expect(runs).toHaveLength(0)
    expect((await getJob(jobId)).status).toBe('canceled')
  })
})
