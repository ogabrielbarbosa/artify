import { afterAll, describe, expect, it } from 'vitest'
import type { PgBoss } from 'pg-boss'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { bossEnqueue } from '../src/boss.js'
import type { QueueName } from '../src/deps.js'
import { cancelPublish, markPublishFailed, PublishStateError, requestPublish, schedulePublish } from '../src/publishing/transitions.js'
import { endTestSql, testSql } from './fakes.js'
import { created, insertAccount, newCompany } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

const sent: { queue: QueueName; data: any }[] = []
const deps = () => ({ sql: testSql(), enqueue: async (queue: QueueName, data: object) => void sent.push({ queue, data }) })

async function setup(state: Record<string, unknown> = {}) {
  const u = await newCompany()
  const accountId = await insertAccount(u)
  const [c] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, origin) values (${u.companyId}, 'Card', 'web') returning id`
  if (Object.keys(state).length) {
    const sets = Object.entries(state)
    for (const [k, v] of sets) await adminSql.unsafe(`update pipeline_card set ${k} = $1 where id = $2`, [v as never, c!.id])
  }
  const origin = { origin: 'web' as const, originDetail: null, createdBy: u.userId }
  return { u, accountId, cardId: c!.id, origin }
}
const cardRow = async (id: string) => (await adminSql`select * from pipeline_card where id = ${id}`)[0]!
const reasonOf = async (p: Promise<unknown>) => ((await p.catch((e) => e)) as PublishStateError).reason

describe('requestPublish', () => {
  it('none → publishing com job publish_card e payload só de ids', async () => {
    const s = await setup()
    sent.length = 0
    const { jobId } = await requestPublish(deps(), { companyId: s.u.companyId, cardId: s.cardId, accountId: s.accountId, force: false, ...s.origin })
    const card = await cardRow(s.cardId)
    expect(card).toMatchObject({ publish_status: 'publishing', publish_job_id: jobId, publish_requested_by: s.u.userId })
    const [job] = await adminSql`select kind, account_id, status from job where id = ${jobId}`
    expect(job).toMatchObject({ kind: 'publish_card', account_id: s.accountId, status: 'queued' })
    expect(sent).toEqual([{ queue: 'publish_card', data: { jobId, companyId: s.u.companyId, cardId: s.cardId } }])
  })

  it('publishing/published → wrong_state sem job', async () => {
    for (const st of ['publishing', 'published']) {
      const s = await setup({ publish_status: st })
      sent.length = 0
      expect(
        await reasonOf(requestPublish(deps(), { companyId: s.u.companyId, cardId: s.cardId, accountId: s.accountId, force: false, ...s.origin })),
      ).toBe('wrong_state')
      expect(sent).toHaveLength(0)
      expect(await adminSql`select 1 from job where company_id = ${s.u.companyId} and kind = 'publish_card'`).toHaveLength(0)
    }
  })

  it('publish_unconfirmed exige force; com force zera o estado', async () => {
    const s = await setup({
      publish_status: 'failed',
      publish_error_code: 'publish_unconfirmed',
      external_container_id: 'c1',
    })
    await adminSql`update pipeline_card set publish_state = '{"v":1,"publishCalledAt":"x"}' where id = ${s.cardId}`
    const a = { companyId: s.u.companyId, cardId: s.cardId, accountId: s.accountId, ...s.origin }
    expect(await reasonOf(requestPublish(deps(), { ...a, force: false }))).toBe('unconfirmed')
    await requestPublish(deps(), { ...a, force: true })
    const card = await cardRow(s.cardId)
    expect(card.publish_state).toEqual({})
    expect(card.external_container_id).toBeNull()
    expect(card.publish_error_code).toBeNull()
  })

  it('retry sem force mantém publishCalledAt e tira o container', async () => {
    const s = await setup({ publish_status: 'failed', publish_error_code: 'retries_exhausted', external_container_id: 'c1' })
    await adminSql`update pipeline_card set publish_state = '{"v":1,"publishCalledAt":"t","children":[{"mediaId":"a"}]}' where id = ${s.cardId}`
    await requestPublish(deps(), { companyId: s.u.companyId, cardId: s.cardId, accountId: s.accountId, force: false, ...s.origin })
    const card = await cardRow(s.cardId)
    expect(card.publish_state).toEqual({ v: 1, publishCalledAt: 't' })
    expect(card.external_container_id).toBeNull()
  })
})

describe('schedule, cancel e falha', () => {
  it('schedulePublish e cancelPublish', async () => {
    const s = await setup()
    const at = new Date(Date.now() + 3_600_000)
    await schedulePublish(testSql(), { companyId: s.u.companyId, cardId: s.cardId, plannedFor: at, ...s.origin })
    let card = await cardRow(s.cardId)
    expect(card).toMatchObject({ publish_status: 'scheduled', auto_publish: true })
    expect(new Date(card.planned_for).getTime()).toBe(at.getTime())
    await cancelPublish(testSql(), { companyId: s.u.companyId, cardId: s.cardId })
    card = await cardRow(s.cardId)
    expect(card).toMatchObject({ publish_status: 'none', auto_publish: false })
    expect(await reasonOf(cancelPublish(testSql(), { companyId: s.u.companyId, cardId: s.cardId }))).toBe('wrong_state')
  })

  it('cancelar publicando → wrong_state; agendar unconfirmed → unconfirmed', async () => {
    const p = await setup({ publish_status: 'publishing' })
    expect(await reasonOf(cancelPublish(testSql(), { companyId: p.u.companyId, cardId: p.cardId }))).toBe('wrong_state')
    const f = await setup({ publish_status: 'failed', publish_error_code: 'publish_unconfirmed' })
    expect(
      await reasonOf(schedulePublish(testSql(), { companyId: f.u.companyId, cardId: f.cardId, plannedFor: new Date(Date.now() + 3600e3), ...f.origin })),
    ).toBe('unconfirmed')
  })

  it('markPublishFailed só com o job dono', async () => {
    const s = await setup()
    const { jobId } = await requestPublish(deps(), { companyId: s.u.companyId, cardId: s.cardId, accountId: s.accountId, force: false, ...s.origin })
    expect(await markPublishFailed(testSql(), { cardId: s.cardId, jobId: '00000000-0000-0000-0000-000000000000', code: 'internal', message: 'x' })).toBe(false)
    expect((await cardRow(s.cardId)).publish_status).toBe('publishing')
    expect(await markPublishFailed(testSql(), { cardId: s.cardId, jobId, code: 'rate_limited', message: 'limite' })).toBe(true)
    expect(await cardRow(s.cardId)).toMatchObject({ publish_status: 'failed', publish_error_code: 'rate_limited', publish_error: 'limite' })
  })
})

describe('bossEnqueue', () => {
  it('publish_card com singletonKey = cardId e startAfter', async () => {
    const calls: { queue: string; options: any }[] = []
    const boss = { send: async (queue: string, _d: unknown, options: unknown) => void calls.push({ queue, options }) } as unknown as PgBoss
    const enqueue = bossEnqueue(boss)
    await enqueue('publish_card', { jobId: 'j', companyId: 'c', cardId: 'card-1' })
    await enqueue('sync_account', { jobId: 'j' }, { startAfterSeconds: 1200 })
    expect(calls[0]!.options).toEqual({ singletonKey: 'card-1' })
    expect(calls[1]!.options).toEqual({ startAfter: 1200 })
  })
})
