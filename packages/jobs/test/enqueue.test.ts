import { eq } from 'drizzle-orm'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { schema } from '@repo/db'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import type { Enqueue, QueueName } from '../src/deps.js'
import { enqueueAnalyzeUrl, enqueueIngest, enqueueResearch, enqueueSync, enqueueSyncProfile, enqueueVoiceGuide } from '../src/enqueue.js'
import { dailySync } from '../src/handlers/daily.js'
import { dailyResearch } from '../src/handlers/research.js'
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

  it('enqueueSync e enqueueAnalyzeUrl mandam o payload de cada handler', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const { sent, enqueue } = recordingEnqueue()
    const deps = { sql: testSql(), enqueue }
    const origin = { origin: 'web' as const, originDetail: null, createdBy: u.userId }

    const sync = await enqueueSync(deps, { companyId: u.companyId, accountId, ...origin })
    const url = 'https://www.instagram.com/p/ABC123/'
    const analyze = await enqueueAnalyzeUrl(deps, { companyId: u.companyId, platform: 'instagram', url, ...origin })

    expect(sent.map(({ queue, data }) => ({ queue, data }))).toEqual([
      { queue: 'sync_account', data: { accountId, companyId: u.companyId, jobId: sync.jobId } },
      { queue: 'analyze_url', data: { companyId: u.companyId, jobId: analyze.jobId, url, platform: 'instagram', ...origin } },
    ])
    expect(await getJob(sync.jobId)).toMatchObject({ kind: 'sync_account', accountId })
    expect(await getJob(analyze.jobId)).toMatchObject({ kind: 'analyze_url', accountId: null })
  })
})

describe('enqueueResearch', () => {
  it('grava job research_day queued e envia para research_day com origem', async () => {
    const u = await newCompany()
    const { sent, enqueue } = recordingEnqueue()
    const origin = { origin: 'mcp' as const, originDetail: 'ChatGPT', createdBy: u.userId }
    const r = await enqueueResearch({ sql: testSql(), enqueue }, { companyId: u.companyId, ...origin })
    expect(sent).toEqual([
      { queue: 'research_day', data: { companyId: u.companyId, jobId: r.jobId, ...origin }, inTx: true },
    ])
    expect(await getJob(r.jobId)).toMatchObject({ kind: 'research_day', status: 'queued', accountId: null, ...origin })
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

  it('dailyResearch enfileira só companies com contexto (nicho, bio própria ou post próprio analisado)', async () => {
    const withNiche = await newCompany()
    const withBio = await newCompany()
    const withTopic = await newCompany()
    const bareOwn = await newCompany()
    const rivalBio = await newCompany()
    const empty = await newCompany()
    const blankNiche = await newCompany()
    await adminSql`update public.company set niche = 'confeitaria' where id = ${withNiche.companyId}`
    await adminSql`update public.company set niche = '   ' where id = ${blankNiche.companyId}`
    const bioAccount = await insertAccount(withBio, { kind: 'own', handle: 'minha' })
    await adminSql`update public.account set bio = 'Bolos caseiros' where id = ${bioAccount}`
    const topicAccount = await insertAccount(withTopic, { kind: 'own', handle: 'tema' })
    const [post] = await db()
      .insert(schema.post)
      .values({ companyId: withTopic.companyId, accountId: topicAccount, externalId: 'p1', format: 'reel', postedAt: new Date() })
      .returning({ id: schema.post.id })
    await db()
      .insert(schema.postAnalysis)
      .values({ companyId: withTopic.companyId, postId: post!.id, model: 'm', topic: 'bolo de pote' })
    await insertAccount(bareOwn, { kind: 'own', handle: 'sozinha' })
    const rival = await insertAccount(rivalBio, { kind: 'rival', handle: 'rival' })
    await adminSql`update public.account set bio = 'bio do rival' where id = ${rival}`
    const { sent, enqueue } = recordingEnqueue()

    await dailyResearch(fakeDeps({ enqueue }))

    const mine = [withNiche, withBio, withTopic, bareOwn, rivalBio, empty, blankNiche]
    const queued = sent.filter((s) => mine.some((c) => c.companyId === s.data.companyId))
    const expected = [withNiche, withBio, withTopic].map((c) => c.companyId)
    expect(queued.map((s) => s.data.companyId).sort()).toEqual(expected.sort())
    for (const id of expected) {
      const [job] = await jobsOf(id)
      expect(job).toMatchObject({ kind: 'research_day', origin: 'automation', originDetail: 'daily_research', createdBy: null })
    }
    for (const c of [bareOwn, rivalBio, empty, blankNiche]) expect(await jobsOf(c.companyId)).toHaveLength(0)
    expect(queued.every((s) => s.queue === 'research_day' && s.inTx)).toBe(true)
  })

  it.each(['queued', 'running'] as const)('dailyResearch pula a company que já tem research_day %s', async (status) => {
    const busy = await newCompany()
    const idle = await newCompany()
    for (const c of [busy, idle]) await adminSql`update public.company set niche = 'confeitaria' where id = ${c.companyId}`
    await adminSql`insert into public.job (company_id, kind, status, origin) values (${busy.companyId}, 'research_day', ${status}::job_status, 'web')`
    const { sent, enqueue } = recordingEnqueue()

    await dailyResearch(fakeDeps({ enqueue }))

    expect(sent.some((s) => s.data.companyId === busy.companyId)).toBe(false)
    expect(await jobsOf(busy.companyId)).toHaveLength(1)
    expect(sent.filter((s) => s.data.companyId === idle.companyId)).toHaveLength(1)
  })

  it('dailyResearch enfileira de novo quando o research_day anterior já terminou', async () => {
    const c = await newCompany()
    await adminSql`update public.company set niche = 'confeitaria' where id = ${c.companyId}`
    await adminSql`insert into public.job (company_id, kind, status, origin) values (${c.companyId}, 'research_day', 'succeeded', 'automation')`
    const { sent, enqueue } = recordingEnqueue()
    await dailyResearch(fakeDeps({ enqueue }))
    expect(sent.filter((s) => s.data.companyId === c.companyId)).toHaveLength(1)
  })

  it('dailyResearch: uma company que falha não impede as outras', async () => {
    const bad = await newCompany()
    const good = await newCompany()
    for (const c of [bad, good]) await adminSql`update public.company set niche = 'confeitaria' where id = ${c.companyId}`
    const { sent, enqueue } = recordingEnqueue((d) => d.companyId === bad.companyId)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    let logged = 0
    try {
      await dailyResearch(fakeDeps({ enqueue }))
      logged = log.mock.calls.length
    } finally {
      log.mockRestore()
    }

    expect(await jobsOf(bad.companyId)).toHaveLength(0)
    const [job] = await jobsOf(good.companyId)
    expect(job).toMatchObject({ kind: 'research_day', originDetail: 'daily_research' })
    expect(sent.filter((s) => s.data.companyId === good.companyId)).toHaveLength(1)
    expect(logged).toBeGreaterThan(0)
  })
})

describe('enqueueVoiceGuide', () => {
  it('grava job voice_guide queued com a origem e envia { companyId, jobId, force: true } na transação', async () => {
    const u = await newCompany()
    const { sent, enqueue } = recordingEnqueue()
    const { jobId } = await enqueueVoiceGuide(
      { sql: testSql(), enqueue },
      { companyId: u.companyId, origin: 'web', originDetail: null, createdBy: u.userId },
    )
    expect(await getJob(jobId)).toMatchObject({ kind: 'voice_guide', status: 'queued', origin: 'web', createdBy: u.userId })
    expect(sent).toEqual([{ queue: 'voice_guide', data: { companyId: u.companyId, jobId, force: true }, inTx: true }])
  })
})
