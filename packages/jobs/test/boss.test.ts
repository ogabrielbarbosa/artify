import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PgBoss } from 'pg-boss'
import { adminSql, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { QUEUES, bossEnqueue, createBoss, createQueues, onJobFailed, registerWorkers, scheduleCrons, txDb } from '../src/boss.js'
import {
  ANALYZE_EXPIRE_SECONDS,
  BRIEF_EXPIRE_SECONDS,
  ANALYZE_HEARTBEAT_SECONDS,
  APIFY_ACTOR_TIMEOUT_SECS,
  APIFY_QUEUE_EXPIRE_SECONDS,
  CRON_TZ,
  DAILY_PROFILES_CRON,
  DAILY_RESEARCH_CRON,
  DAILY_SYNC_CRON,
  JOB_RETRY_LIMIT,
  RETRY_DELAY_MAX_SECONDS,
  RETRY_DELAY_SECONDS,
  WEEKLY_BRIEF_CRON,
} from '../src/config.js'
import { enqueueIngest, enqueueResearch } from '../src/enqueue.js'
import { endTestSql, fakeAI, fakeDeps, fakeInstagram, testSql } from './fakes.js'
import { created, getJob, insertAccount, newCompany } from './helpers.js'

// Schema próprio por execução: não colide com o `pgboss` do dev nem com outra rodada.
const SCHEMA = `pgboss_test_${randomBytes(4).toString('hex')}`
let boss: PgBoss

beforeAll(async () => {
  boss = createBoss(databaseUrl, { schema: SCHEMA, max: 4 })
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
  it('createQueues cria as filas com retries, backoff, expiração e deadLetters certos', async () => {
    await createQueues(boss)

    // Spec: "tenta até 3 vezes" = 1 tentativa + 2 retries; backoff de 1 min até 15 min.
    expect(JOB_RETRY_LIMIT).toBe(2)
    expect([RETRY_DELAY_SECONDS, RETRY_DELAY_MAX_SECONDS]).toEqual([60, 900])
    const retries = {
      retryLimit: JOB_RETRY_LIMIT,
      retryBackoff: true,
      retryDelay: RETRY_DELAY_SECONDS,
      retryDelayMax: RETRY_DELAY_MAX_SECONDS,
    }
    // O run do Apify acaba antes da fila dar o job por perdido.
    expect(APIFY_QUEUE_EXPIRE_SECONDS).toBe(1800)
    expect(APIFY_ACTOR_TIMEOUT_SECS).toBeLessThan(APIFY_QUEUE_EXPIRE_SECONDS)

    const queues = new Map((await boss.getQueues()).map((q) => [q.name, q]))
    for (const name of ['ingest_account', 'sync_account', 'analyze_url', 'research_day', 'reanalyze_post', 'sync_profile']) {
      expect(queues.get(name)).toMatchObject({
        ...retries,
        deadLetter: 'job_failed',
        expireInSeconds: APIFY_QUEUE_EXPIRE_SECONDS,
      })
    }
    expect(queues.get('analyze_post')).toMatchObject({
      ...retries,
      deadLetter: 'analyze_post_failed',
      policy: 'exclusive',
      expireInSeconds: ANALYZE_EXPIRE_SECONDS,
      heartbeatSeconds: ANALYZE_HEARTBEAT_SECONDS,
    })
    expect([ANALYZE_EXPIRE_SECONDS, ANALYZE_HEARTBEAT_SECONDS]).toEqual([900, 60])
    for (const name of ['analyze_post_failed', 'job_failed', 'daily_sync', 'daily_research', 'daily_profiles']) {
      expect(queues.get(name)).toMatchObject(retries)
      expect(queues.get(name)!.deadLetter ?? null).toBeNull()
    }
    // Canva com imagens: 1 tentativa + 2 retries; esgotou, `job_failed` fecha o job.
    expect(queues.get('canvas_image')).toMatchObject({ ...retries, retryLimit: 2, deadLetter: 'job_failed', expireInSeconds: 300 })
  })

  it('createQueues corrige a config de fila que já existia', async () => {
    // Filas que já existiam com outra config: sem dead letter / com uma que não deveria ter.
    for (const name of ['job_failed', 'sync_account', 'daily_sync']) await boss.createQueue(name, {})
    await boss.updateQueue('sync_account', { retryLimit: 0, retryBackoff: false, deadLetter: null, expireInSeconds: 5 })
    await boss.updateQueue('daily_sync', { retryLimit: 7, deadLetter: 'job_failed', heartbeatSeconds: 30 })

    await createQueues(boss)

    expect(await boss.getQueue('sync_account')).toMatchObject({
      retryLimit: JOB_RETRY_LIMIT,
      retryBackoff: true,
      deadLetter: 'job_failed',
      expireInSeconds: APIFY_QUEUE_EXPIRE_SECONDS,
    })
    const daily = await boss.getQueue('daily_sync')
    expect(daily).toMatchObject({ retryLimit: JOB_RETRY_LIMIT, retryBackoff: true })
    expect(daily!.deadLetter ?? null).toBeNull()
    expect(daily!.heartbeatSeconds ?? null).toBeNull()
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
        await enqueue('research_day', { companyId: u.companyId, jobId: marker }, { tx })
        throw new Error('volta')
      })
      .catch(() => {})
    expect(await boss.findJobs('research_day', { data: { jobId: marker } })).toHaveLength(0)
  })

  it('opções com Date dentro da transação chegam ao banco como o mesmo instante', async () => {
    const marker = `date-${Date.now()}`
    const startAfter = new Date(Date.now() + 3_600_000)
    startAfter.setMilliseconds(0)
    await testSql().begin(async (tx) => {
      // O adaptador recebe Date como parâmetro cru...
      const { rows } = await txDb(tx).executeSql('select $1::timestamptz as t', [startAfter])
      expect(new Date(rows[0].t).toISOString()).toBe(startAfter.toISOString())
      // ...e o pg-boss, que serializa as opções do job, também.
      await boss.send('research_day', { jobId: marker }, { db: txDb(tx), startAfter })
    })
    const [job] = await boss.findJobs('research_day', { data: { jobId: marker } })
    expect(new Date(job!.startAfter).toISOString()).toBe(startAfter.toISOString())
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

  it('coletas pausadas: scheduleCrons tira as rotinas de busca e mantém as outras', async () => {
    await createQueues(boss)
    const on = { connections: { instagram: {} } as never, cardMedia: {} as never }
    const names = async () => new Set((await boss.getSchedules()).map((s) => s.name))
    const searches = ['daily_sync', 'daily_research', 'daily_profiles', 'daily_comments', 'daily_official_insights']
    await scheduleCrons(boss, on)
    for (const n of searches) expect(await names()).toContain(n)
    await scheduleCrons(boss, { ...on, collectionPaused: true })
    for (const n of searches) expect(await names()).not.toContain(n)
    for (const n of ['publish_due', 'refresh_connections', 'weekly_brief']) expect(await names()).toContain(n)
  })

  it('coletas pausadas: o job manual fecha como collection_paused sem chamar a fonte', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const instagram = fakeInstagram()
    let calls = 0
    instagram.fetchProfile = async () => {
      calls++
      throw new Error('não deveria chamar')
    }
    const deps = { ...fakeDeps({ instagram, enqueue: bossEnqueue(boss) }), collectionPaused: true }
    await registerWorkers(boss, deps)
    const { jobId } = await enqueueIngest(deps, {
      companyId: u.companyId,
      accountId,
      origin: 'web',
      originDetail: null,
      createdBy: u.userId,
    })
    const job = await waitFor(() => getJob(jobId), (j) => j.status === 'failed')
    expect(job.error).toBe('collection_paused')
    expect(calls).toBe(0)
    for (const q of Object.values(QUEUES)) await boss.offWork(q)
  }, 45_000)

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

  it('scheduleCrons agenda daily_research às 0 4 * * * em America/Sao_Paulo e não agenda daily_reddit', async () => {
    await createQueues(boss)
    await scheduleCrons(boss)
    const schedules = new Map((await boss.getSchedules()).map((s) => [s.name, s]))
    expect(schedules.get('daily_sync')).toMatchObject({ cron: DAILY_SYNC_CRON, timezone: CRON_TZ })
    expect(schedules.get('daily_research')).toMatchObject({ cron: '0 4 * * *', timezone: 'America/Sao_Paulo' })
    expect(DAILY_RESEARCH_CRON).toBe('0 4 * * *')
    expect(schedules.has('daily_reddit')).toBe(false)
    expect(schedules.get('daily_profiles')).toMatchObject({ cron: '0 4 * * *', timezone: 'America/Sao_Paulo' })
    expect(DAILY_PROFILES_CRON).toBe('0 4 * * *')
    expect(CRON_TZ).toBe('America/Sao_Paulo')
  })

  // A — ciclo de aprendizado: brief semanal.
  it('weekly_brief e weekly_brief_company: config, singletonKey por company e cron de segunda 5h', async () => {
    await createQueues(boss)
    expect(await boss.getQueue('weekly_brief')).toMatchObject({ retryLimit: JOB_RETRY_LIMIT, retryBackoff: true })
    const perCompany = await boss.getQueue('weekly_brief_company')
    expect(perCompany).toMatchObject({ retryLimit: JOB_RETRY_LIMIT, policy: 'exclusive', expireInSeconds: BRIEF_EXPIRE_SECONDS })
    expect(perCompany!.deadLetter ?? null).toBeNull()
    expect(BRIEF_EXPIRE_SECONDS).toBe(600)

    const enqueue = bossEnqueue(boss)
    const companyId = crypto.randomUUID()
    await enqueue('weekly_brief_company', { companyId })
    await enqueue('weekly_brief_company', { companyId })
    const jobs = await boss.findJobs('weekly_brief_company', { data: { companyId } })
    expect(jobs).toHaveLength(1)
    expect(jobs[0]!.singletonKey).toBe(companyId)

    await scheduleCrons(boss)
    const schedules = new Map((await boss.getSchedules()).map((s) => [s.name, s]))
    expect(schedules.get('weekly_brief')).toMatchObject({ cron: '0 5 * * 1', timezone: 'America/Sao_Paulo' })
    // I — coletas: limpeza dos itens brutos.
    expect(schedules.get('job_item_cleanup')).toMatchObject({ cron: '45 3 * * *', timezone: 'America/Sao_Paulo' })
    // I — carrossel: limpeza das fotos só com o bucket configurado.
    expect(schedules.has('carousel_photo_cleanup')).toBe(false)
    await scheduleCrons(boss, { carouselPhotos: {} as never })
    const withPhotos = new Map((await boss.getSchedules()).map((s) => [s.name, s]))
    expect(withPhotos.get('carousel_photo_cleanup')).toMatchObject({ cron: '50 3 * * *', timezone: 'America/Sao_Paulo' })
    expect(WEEKLY_BRIEF_CRON).toBe('0 5 * * 1')
  })

  it('scheduleCrons remove o agendamento antigo daily_reddit e tolera a ausência dele', async () => {
    await boss.createQueue('daily_reddit')
    await boss.schedule('daily_reddit', '30 4 * * *', null, { tz: CRON_TZ })
    await scheduleCrons(boss)
    expect((await boss.getSchedules()).some((s) => s.name === 'daily_reddit')).toBe(false)
    await expect(scheduleCrons(boss)).resolves.toBeUndefined()
  })

  it('research_day que esgota as tentativas deixa o job failed (dead letter job_failed)', async () => {
    const u = await newCompany()
    const ai = fakeAI({ structured: (async () => { throw new Error('gemini fora do ar') }) as any })
    const deps = fakeDeps({ ai, enqueue: bossEnqueue(boss) })
    await adminSql`update public.company set niche = 'confeitaria' where id = ${u.companyId}`

    await registerWorkers(boss, deps)
    expect(await boss.getQueue('research_day')).toMatchObject({ deadLetter: 'job_failed' })
    await boss.updateQueue('research_day', { retryLimit: 1, retryBackoff: false, retryDelay: 0 })

    const { jobId } = await enqueueResearch(deps, {
      companyId: u.companyId,
      origin: 'web',
      originDetail: null,
      createdBy: u.userId,
    })
    const job = await waitFor(
      () => getJob(jobId),
      (j) => j.status === 'failed',
    )
    expect(job).toMatchObject({ status: 'failed', error: 'retries_exhausted: gemini fora do ar' })
  }, 45_000)

  it('voice_guide: fila stately com dead letter job_failed', async () => {
    await createQueues(boss)
    expect(await boss.getQueue('voice_guide')).toMatchObject({ policy: 'stately', deadLetter: 'job_failed' })
  })

  it('voice_guide automático: singletonKey = company, espera de 15 min, um só na fila', async () => {
    await createQueues(boss)
    const enqueue = bossEnqueue(boss)
    const companyId = crypto.randomUUID()
    const before = Date.now()
    await enqueue('voice_guide', { companyId })
    await enqueue('voice_guide', { companyId })
    const jobs = await boss.findJobs('voice_guide', { data: { companyId } })
    expect(jobs).toHaveLength(1)
    expect(jobs[0]!.singletonKey).toBe(companyId)
    expect(new Date(jobs[0]!.startAfter).getTime()).toBeGreaterThanOrEqual(before + 890_000)
  })

  it('voice_guide forçado: singletonKey manual:<company>, sem espera', async () => {
    await createQueues(boss)
    const enqueue = bossEnqueue(boss)
    const companyId = crypto.randomUUID()
    await enqueue('voice_guide', { companyId, jobId: crypto.randomUUID(), force: true })
    const [job] = await boss.findJobs('voice_guide', { data: { companyId } })
    expect(job!.singletonKey).toBe(`manual:${companyId}`)
    expect(new Date(job!.startAfter).getTime()).toBeLessThan(Date.now() + 60_000)
  })

  it('job_failed sem jobId (voice_guide automático) não quebra', async () => {
    await expect(onJobFailed(fakeDeps(), { companyId: crypto.randomUUID() }, 'retries_exhausted: x')).resolves.toBeUndefined()
  })

  it('D: crons de publicação só com conexões e mídia configuradas', async () => {
    await createQueues(boss)
    await scheduleCrons(boss)
    let names = new Set((await boss.getSchedules()).map((x) => x.name))
    for (const n of ['publish_due', 'refresh_connections', 'card_media_cleanup']) expect(names.has(n)).toBe(false)
    const d = fakeDeps()
    await scheduleCrons(boss, { connections: { sql: d.sql, now: d.now }, cardMedia: {} as never })
    const schedules = new Map((await boss.getSchedules()).map((x) => [x.name, x]))
    expect(schedules.get('publish_due')).toMatchObject({ cron: '*/5 * * * *', timezone: CRON_TZ })
    expect(schedules.get('refresh_connections')).toMatchObject({ cron: '0 3 * * *' })
    expect(schedules.get('card_media_cleanup')).toMatchObject({ cron: '30 3 * * *' })
    await scheduleCrons(boss)
    names = new Set((await boss.getSchedules()).map((x) => x.name))
    expect(names.has('publish_due')).toBe(false)
  })
  // C2 — métricas oficiais do Instagram
  it('C2: official_insights exclusiva por conta, 15 min, cron das 4h só com o Instagram oficial', async () => {
    await createQueues(boss)
    expect(await boss.getQueue('daily_official_insights')).toMatchObject({ retryLimit: JOB_RETRY_LIMIT, retryBackoff: true })
    expect(await boss.getQueue('official_insights')).toMatchObject({ policy: 'exclusive', expireInSeconds: 900 })

    const enqueue = bossEnqueue(boss)
    const accountId = crypto.randomUUID()
    await enqueue('official_insights', { companyId: crypto.randomUUID(), accountId })
    await enqueue('official_insights', { companyId: crypto.randomUUID(), accountId })
    const jobs = await boss.findJobs('official_insights', { data: { accountId } })
    expect(jobs).toHaveLength(1)
    expect(jobs[0]!.singletonKey).toBe(accountId)

    await scheduleCrons(boss)
    expect(new Set((await boss.getSchedules()).map((x) => x.name)).has('daily_official_insights')).toBe(false)
    const d = fakeDeps()
    await scheduleCrons(boss, { connections: { sql: d.sql, now: d.now, instagram: {} as never } })
    const schedules = new Map((await boss.getSchedules()).map((x) => [x.name, x]))
    expect(schedules.get('daily_official_insights')).toMatchObject({ cron: '0 4 * * *', timezone: 'America/Sao_Paulo' })
    await scheduleCrons(boss)
    expect(new Set((await boss.getSchedules()).map((x) => x.name)).has('daily_official_insights')).toBe(false)
  })

  // E — comentários: daily_comments às 3h só com as conexões configuradas.
  it('scheduleCrons agenda daily_comments às 0 3 * * * só com connections', async () => {
    await createQueues(boss)
    const d = fakeDeps()
    await scheduleCrons(boss, { connections: { sql: d.sql, now: d.now }, cardMedia: {} as never })
    let schedules = new Map((await boss.getSchedules()).map((s) => [s.name, s]))
    expect(schedules.get('daily_comments')).toMatchObject({ cron: '0 3 * * *', timezone: 'America/Sao_Paulo' })
    expect(await boss.getQueue('collect_comments')).toMatchObject({ deadLetter: 'job_failed' })
    await scheduleCrons(boss)
    schedules = new Map((await boss.getSchedules()).map((s) => [s.name, s]))
    expect(schedules.has('daily_comments')).toBe(false)
  })
})
