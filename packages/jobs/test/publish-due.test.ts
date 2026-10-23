import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { markPublishFailedFromJob } from '../src/boss.js'
import type { QueueName } from '../src/deps.js'
import { MISSED_SCHEDULE_MESSAGE, publishDue } from '../src/publishing/publish-due.js'
import { endTestSql, testSql } from './fakes.js'
import { useTestKeys } from './fakes-official.js'
import { created, insertAccount, newCompany } from './helpers.js'
import { cardRow, publishSetup } from './publish-helpers.js'

beforeAll(() => useTestKeys())
afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

async function scheduled(minutesFromNow: number, o: { ownAccount?: boolean } = {}) {
  const u = await newCompany()
  if (o.ownAccount !== false) await insertAccount(u)
  const [c] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, origin, publish_status, auto_publish, planned_for,
      publish_requested_by)
    values (${u.companyId}, 'Agendado', 'instagram', 'reel', 'web', 'scheduled', true,
      now() + make_interval(mins => ${minutesFromNow}), ${u.userId})
    returning id`
  return { u, cardId: c!.id }
}

function deps() {
  const sent: { queue: QueueName; data: any }[] = []
  return { sent, deps: { sql: testSql(), now: () => new Date(), enqueue: async (queue: QueueName, data: object) => void sent.push({ queue, data }) } }
}

describe('publishDue', () => {
  it('vencido vira publishing com origem automation; futuro fica', async () => {
    const due = await scheduled(-1)
    const later = await scheduled(60)
    const d = deps()
    const r = await publishDue(d.deps, { companyIds: [due.u.companyId, later.u.companyId] })
    expect(r).toEqual({ queued: 1, missed: 0, notConnected: 0 })
    const card = await cardRow(due.cardId)
    expect(card.publish_status).toBe('publishing')
    const [job] = await adminSql`select origin, origin_detail, created_by, kind from job where id = ${card.publish_job_id}`
    expect(job).toMatchObject({ kind: 'publish_card', origin: 'automation', origin_detail: 'publish_due', created_by: due.u.userId })
    expect((await cardRow(later.cardId)).publish_status).toBe('scheduled')
    expect(d.sent).toHaveLength(1)
  })

  it('mais de 6 h atrasado → missed_schedule', async () => {
    const s = await scheduled(-7 * 60)
    await publishDue(deps().deps, { companyIds: [s.u.companyId] })
    expect(await cardRow(s.cardId)).toMatchObject({
      publish_status: 'failed',
      publish_error_code: 'missed_schedule',
      publish_error: MISSED_SCHEDULE_MESSAGE,
    })
  })

  it('sem conta própria → not_connected', async () => {
    const s = await scheduled(-1, { ownAccount: false })
    const r = await publishDue(deps().deps, { companyIds: [s.u.companyId] })
    expect(r.notConnected).toBe(1)
    expect((await cardRow(s.cardId)).publish_error_code).toBe('not_connected')
  })

  it('duas rodadas não geram dois jobs', async () => {
    const s = await scheduled(-1)
    const d = deps()
    await Promise.all([publishDue(d.deps, { companyIds: [s.u.companyId] }), publishDue(d.deps, { companyIds: [s.u.companyId] })])
    await publishDue(d.deps, { companyIds: [s.u.companyId] })
    const jobs = await adminSql`select 1 from job where company_id = ${s.u.companyId} and kind = 'publish_card'`
    expect(jobs).toHaveLength(1)
    expect(d.sent).toHaveLength(1)
  })
})

describe('job_failed com cardId', () => {
  it('esgotou as tentativas → retries_exhausted; processando → processing_timeout', async () => {
    const a = await publishSetup({})
    await markPublishFailedFromJob({ sql: testSql() }, a.cardId, a.jobId, 'boom')
    expect((await cardRow(a.cardId)).publish_error_code).toBe('retries_exhausted')
    const b = await publishSetup({})
    await markPublishFailedFromJob({ sql: testSql() }, b.cardId, b.jobId, 'still_processing: x')
    expect((await cardRow(b.cardId)).publish_error_code).toBe('processing_timeout')
    // Outro job (cancelado e republicado) não é tocado.
    const c = await publishSetup({})
    await markPublishFailedFromJob({ sql: testSql() }, c.cardId, '00000000-0000-0000-0000-000000000000', 'boom')
    expect((await cardRow(c.cardId)).publish_status).toBe('publishing')
  })
})
