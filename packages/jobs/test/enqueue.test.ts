import { eq } from 'drizzle-orm'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { schema } from '@repo/db'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import type { Enqueue, QueueName } from '../src/deps.js'
import { enqueueAnalyzeUrl, enqueueIngest, enqueueRedditSync, enqueueSync, enqueueSyncProfile } from '../src/enqueue.js'
import { dailySync } from '../src/handlers/daily.js'
import { dailyReddit } from '../src/handlers/reddit.js'
import { endTestSql, fakeDeps, testSql } from './fakes.js'
import { created, db, getJob, insertAccount, newCompany } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

type Sent = { queue: QueueName; data: any; inTx: boolean }

/** Enqueue fake: registra o que foi enviado e se veio com a transação do job; `failWhen` simula a fila recusando. */
function recordingEnqueue(failWhen: (data: any) => boolean = () => false) {
  const sent: Sent[] = []
  const enqueue: Enqueue = async (queue, data, opts) => {
    if (failWhen(data)) throw new Error('fila recusou')
    sent.push({ queue, data, inTx: opts?.tx !== undefined })
  }
  return { sent, enqueue }
}

const jobsOf = (companyId: string) => db().select().from(schema.job).where(eq(schema.job.companyId, companyId))

describe('enqueue*', () => {
  it('enqueueIngest cria a linha de job com a origem e enfileira na mesma transação', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const { sent, enqueue } = recordingEnqueue()

    const { jobId } = await enqueueIngest(
      { sql: testSql(), enqueue },
      { companyId: u.companyId, accountId, origin: 'mcp', originDetail: 'ChatGPT', createdBy: u.userId },
    )

    expect(await getJob(jobId)).toMatchObject({
      companyId: u.companyId,
      kind: 'ingest_account',
      status: 'queued',
      accountId,
      origin: 'mcp',
      originDetail: 'ChatGPT',
      createdBy: u.userId,
    })
    expect(sent).toEqual([
      { queue: 'ingest_account', data: { accountId, companyId: u.companyId, jobId }, inTx: true },
    ])
  })

  it('se a fila recusa, a linha de job não fica (rollback)', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const { enqueue } = recordingEnqueue(() => true)

    await expect(
      enqueueSync(
        { sql: testSql(), enqueue },
        { companyId: u.companyId, accountId, origin: 'web', originDetail: null, createdBy: u.userId },
      ),
    ).rejects.toThrow('fila recusou')
    expect(await jobsOf(u.companyId)).toHaveLength(0)
  })

  it('enqueueSync, enqueueAnalyzeUrl e enqueueRedditSync mandam o payload de cada handler', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const { sent, enqueue } = recordingEnqueue()
    const deps = { sql: testSql(), enqueue }
    const origin = { origin: 'web' as const, originDetail: null, createdBy: u.userId }

    const sync = await enqueueSync(deps, { companyId: u.companyId, accountId, ...origin })
    const url = 'https://www.instagram.com/p/ABC123/'
    const analyze = await enqueueAnalyzeUrl(deps, { companyId: u.companyId, platform: 'instagram', url, ...origin })
    const reddit = await enqueueRedditSync(deps, { companyId: u.companyId, ...origin })

    expect(sent.map(({ queue, data }) => ({ queue, data }))).toEqual([
      { queue: 'sync_account', data: { accountId, companyId: u.companyId, jobId: sync.jobId } },
      { queue: 'analyze_url', data: { companyId: u.companyId, jobId: analyze.jobId, url, platform: 'instagram', ...origin } },
      { queue: 'sync_reddit', data: { companyId: u.companyId, jobId: reddit.jobId } },
    ])
    expect(await getJob(sync.jobId)).toMatchObject({ kind: 'sync_account', accountId })
    expect(await getJob(analyze.jobId)).toMatchObject({ kind: 'analyze_url', accountId: null })
    expect(await getJob(reddit.jobId)).toMatchObject({ kind: 'sync_reddit', accountId: null })
  })
})

describe('enqueueSyncProfile', () => {
  it('grava o job sync_profile com account_id e envia para a fila na mesma transação', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const { sent, enqueue } = recordingEnqueue()
    const r = await enqueueSyncProfile(
      { sql: testSql(), enqueue },
      { companyId: u.companyId, accountId, origin: 'web', originDetail: null, createdBy: u.userId },
    )
    expect(sent).toEqual([
      { queue: 'sync_profile', data: { accountId, companyId: u.companyId, jobId: r.jobId }, inTx: true },
    ])
    expect(await getJob(r.jobId)).toMatchObject({ kind: 'sync_profile', accountId, status: 'queued' })
  })
})

describe('rotinas diárias isolam falhas por item', () => {
  it('dailySync: uma conta que falha ao enfileirar não impede as outras', async () => {
    const u = await newCompany()
    const bad = await insertAccount(u, { kind: 'own', handle: 'quebra' })
    const good = await insertAccount(u, { kind: 'rival', handle: 'funciona' })
    const { sent, enqueue } = recordingEnqueue((d) => d.accountId === bad)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    let logged = 0
    try {
      await dailySync(fakeDeps({ enqueue }))
      logged = log.mock.calls.length
    } finally {
      log.mockRestore()
    }

    const jobs = await jobsOf(u.companyId)
    expect(jobs.map((j) => j.accountId)).toEqual([good])
    expect(sent.filter((s) => s.data.companyId === u.companyId)).toEqual([
      { queue: 'sync_account', data: { accountId: good, companyId: u.companyId, jobId: jobs[0]!.id }, inTx: true },
    ])
    expect(logged).toBeGreaterThan(0)
  })

  it('dailyReddit: uma company que falha não impede as outras', async () => {
    const bad = await newCompany()
    const good = await newCompany()
    for (const c of [bad, good]) {
      await db().insert(schema.subreddit).values({ companyId: c.companyId, name: 'entrepreneur', origin: 'web' })
    }
    const { sent, enqueue } = recordingEnqueue((d) => d.companyId === bad.companyId)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    let logged = 0
    try {
      await dailyReddit(fakeDeps({ enqueue }))
      logged = log.mock.calls.length
    } finally {
      log.mockRestore()
    }

    expect(await jobsOf(bad.companyId)).toHaveLength(0)
    const [job] = await jobsOf(good.companyId)
    expect(job).toMatchObject({ kind: 'sync_reddit', origin: 'automation', originDetail: 'daily_reddit' })
    expect(sent.filter((s) => s.data.companyId === good.companyId)).toEqual([
      { queue: 'sync_reddit', data: { companyId: good.companyId, jobId: job!.id }, inTx: true },
    ])
    expect(logged).toBeGreaterThan(0)
  })
})
