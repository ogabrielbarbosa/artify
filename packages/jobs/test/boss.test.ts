import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PgBoss } from 'pg-boss'
import { adminSql, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { bossEnqueue, createBoss, createQueues, registerWorkers, scheduleCrons } from '../src/boss.js'
import { CRON_TZ, DAILY_REDDIT_CRON, DAILY_SYNC_CRON, JOB_RETRY_LIMIT } from '../src/config.js'
import { enqueueIngest } from '../src/enqueue.js'
import { endTestSql, fakeDeps, fakeInstagram, testSql } from './fakes.js'
import { created, getJob, insertAccount, newCompany } from './helpers.js'

// Schema próprio por execução: não colide com o `pgboss` do dev nem com outra rodada.
const SCHEMA = `pgboss_test_${randomBytes(4).toString('hex')}`
let boss: PgBoss

beforeAll(async () => {
  boss = createBoss(databaseUrl, SCHEMA)
  boss.on('error', (err) => console.error(err))
  await boss.start()
})

afterAll(async () => {
  await boss.stop({ graceful: false })
  await adminSql.unsafe(`drop schema if exists ${SCHEMA} cascade`)
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

async function waitFor<T>(read: () => Promise<T>, done: (v: T) => boolean, timeoutMs = 30_000): Promise<T> {
  const until = Date.now() + timeoutMs
  for (;;) {
    const v = await read()
    if (done(v) || Date.now() > until) return v
    await new Promise((r) => setTimeout(r, 250))
  }
}

describe('pg-boss', () => {
  it('createQueues cria as filas com retries, backoff e deadLetters certos', async () => {
    await createQueues(boss)

    const queues = new Map((await boss.getQueues()).map((q) => [q.name, q]))
    for (const name of ['ingest_account', 'sync_account', 'analyze_url', 'sync_reddit']) {
      expect(queues.get(name)).toMatchObject({ retryLimit: JOB_RETRY_LIMIT, retryBackoff: true, deadLetter: 'job_failed' })
    }
    expect(queues.get('analyze_post')).toMatchObject({
      retryLimit: JOB_RETRY_LIMIT,
      retryBackoff: true,
      deadLetter: 'analyze_post_failed',
      policy: 'exclusive',
    })
    for (const name of ['analyze_post_failed', 'job_failed', 'daily_sync', 'daily_reddit']) {
      expect(queues.get(name)).toMatchObject({ retryLimit: JOB_RETRY_LIMIT, retryBackoff: true })
      expect(queues.get(name)!.deadLetter ?? null).toBeNull()
    }
  })

  it('createQueues corrige a config de fila que já existia', async () => {
    // Filas que já existiam com outra config: sem dead letter / com uma que não deveria ter.
    for (const name of ['job_failed', 'sync_account', 'daily_sync']) await boss.createQueue(name, {})
    await boss.updateQueue('sync_account', { retryLimit: 0, retryBackoff: false, deadLetter: null })
    await boss.updateQueue('daily_sync', { retryLimit: 7, deadLetter: 'job_failed' })

    await createQueues(boss)

    expect(await boss.getQueue('sync_account')).toMatchObject({
      retryLimit: JOB_RETRY_LIMIT,
      retryBackoff: true,
      deadLetter: 'job_failed',
    })
    const daily = await boss.getQueue('daily_sync')
    expect(daily).toMatchObject({ retryLimit: JOB_RETRY_LIMIT, retryBackoff: true })
    expect(daily!.deadLetter ?? null).toBeNull()
  })

  it('enqueue* grava job e pg-boss na mesma transação', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const enqueue = bossEnqueue(boss)

    const { jobId } = await enqueueIngest(
      { sql: testSql(), enqueue },
      { companyId: u.companyId, accountId, origin: 'web', originDetail: null, createdBy: u.userId },
    )
    const sent = await boss.findJobs('ingest_account', { data: { jobId } })
    expect(sent.map((j) => j.data)).toEqual([{ accountId, companyId: u.companyId, jobId }])

    // Envio dentro de uma transação que volta: o job do pg-boss some junto.
    const marker = `rollback-${Date.now()}`
    await testSql()
      .begin(async (tx) => {
        await enqueue('sync_reddit', { companyId: u.companyId, jobId: marker }, { tx })
        throw new Error('volta')
      })
      .catch(() => {})
    expect(await boss.findJobs('sync_reddit', { data: { jobId: marker } })).toHaveLength(0)
  })

  it('analyze_post não duplica o mesmo (jobId, postId) na fila', async () => {
    const enqueue = bossEnqueue(boss)
    const data = { postId: crypto.randomUUID(), companyId: crypto.randomUUID(), jobId: crypto.randomUUID(), media: {} }
    await enqueue('analyze_post', data)
    await enqueue('analyze_post', data)
    const jobs = await boss.findJobs('analyze_post', { data: { postId: data.postId } })
    expect(jobs).toHaveLength(1)
    expect(jobs[0]!.singletonKey).toBe(`${data.jobId}:${data.postId}`)
  })

  it('ingest que falha em todas as tentativas deixa o job failed', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const instagram = fakeInstagram()
    instagram.fetchProfile = async () => {
      throw new Error('apify fora do ar')
    }
    const deps = fakeDeps({ instagram, enqueue: bossEnqueue(boss) })

    await registerWorkers(boss, deps)
    // Depois do registerWorkers (que reaplica a config): mesma dead letter da produção,
    // só sem a espera do backoff para o teste não levar meio minuto.
    await boss.updateQueue('ingest_account', { retryLimit: 1, retryBackoff: false, retryDelay: 0 })

    const { jobId } = await enqueueIngest(deps, {
      companyId: u.companyId,
      accountId,
      origin: 'web',
      originDetail: null,
      createdBy: u.userId,
    })

    const job = await waitFor(
      () => getJob(jobId),
      (j) => j.status === 'failed',
    )
    expect(job).toMatchObject({ status: 'failed', error: 'retries_exhausted: apify fora do ar' })
    expect(job.finishedAt).not.toBeNull()
  }, 45_000)

  it('scheduleCrons registra daily_sync e daily_reddit no fuso de SP', async () => {
    await createQueues(boss)
    await scheduleCrons(boss)
    const schedules = new Map((await boss.getSchedules()).map((s) => [s.name, s]))
    expect(schedules.get('daily_sync')).toMatchObject({ cron: DAILY_SYNC_CRON, timezone: CRON_TZ })
    expect(schedules.get('daily_reddit')).toMatchObject({ cron: DAILY_REDDIT_CRON, timezone: CRON_TZ })
    expect(CRON_TZ).toBe('America/Sao_Paulo')
  })
})
