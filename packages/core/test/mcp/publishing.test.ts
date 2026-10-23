import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, creatorFor, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import type { JobsPort } from '../../src/index.js'
import { CONFIRM_PUBLISH, runTool, TOOLS } from '../../src/mcp/index.js'
import { makeCaller, type U } from './helpers.js'

let sql: Sql
let call: ReturnType<typeof makeCaller>
const created: string[] = []

const jobs = new Proxy({} as JobsPort, {
  get: (_t, method: string) => async (a: any) => {
    if (method === 'requestPublish') {
      await adminSql`update pipeline_card set publish_status = 'publishing' where id = ${a.cardId}`
      return { jobId: randomUUID() }
    }
    if (method === 'schedulePublish') {
      await adminSql`update pipeline_card set publish_status = 'scheduled', auto_publish = true, planned_for = ${a.plannedFor} where id = ${a.cardId}`
      return
    }
    if (method === 'cancelPublish') {
      await adminSql`update pipeline_card set publish_status = 'none', auto_publish = false where id = ${a.cardId}`
      return
    }
    throw new Error(`não usado: ${method}`)
  },
})

beforeAll(() => {
  sql = createSql(databaseUrl)
  call = makeCaller(sql, jobs)
})
afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

async function setup(o: { connect?: boolean; video?: boolean } = {}) {
  const u: U = await createTestUser()
  created.push(u.userId)
  const [acc] = await adminSql<{ id: string }[]>`
    insert into account (company_id, creator_id, kind, platform, handle, origin)
    values (${u.companyId}, ${await creatorFor(u.companyId, 'own')}, 'own', 'instagram', 'conta', 'web') returning id`
  if (o.connect !== false) {
    await adminSql`
      insert into platform_connection (company_id, platform, account_id, external_user_id, username, scopes,
        token_ciphertext, expires_at, origin)
      values (${u.companyId}, 'instagram', ${acc!.id}, 'x', 'conta', ${['instagram_business_content_publish']}, 'v1.segredo',
        now() + interval '3 days', 'web')`
  }
  const [c] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, content, origin)
    values (${u.companyId}, 'Reel', 'instagram', 'reel', ${adminSql.json({ caption: 'Legenda' })}, 'web') returning id`
  if (o.video !== false) {
    await adminSql`
      insert into card_media (company_id, card_id, kind, path, mime, bytes, duration_seconds, status, origin)
      values (${u.companyId}, ${c!.id}, 'video', ${`${u.companyId}/${c!.id}/v.mp4`}, 'video/mp4', 2097152, 30, 'ready', 'web')`
  }
  return { u, cardId: c!.id }
}
const inHoursSp = (h: number) => {
  const d = new Date(Date.now() + h * 3_600_000 - 3 * 3_600_000)
  return `${d.toISOString().slice(0, 19)}-03:00`
}

describe('tools de publicação', () => {
  it('list_card_media sem mídia pede o upload no app', async () => {
    const s = await setup({ video: false })
    const res = await call('list_card_media', { card_id: s.cardId }, s.u)
    expect(res.content[0].text).toContain('Peça à pessoa para subir os arquivos no app, no editor do card (seção Mídia)')
    expect(res.structuredContent).toMatchObject({ items: [], publishable: { ok: false } })
  })

  it('list_card_media com mídia', async () => {
    const s = await setup()
    const res = await call('list_card_media', { card_id: s.cardId }, s.u)
    expect(res.structuredContent).toMatchObject({ publishable: { ok: true }, items: [{ kind: 'video', position: 0, status: 'ready' }] })
  })

  it('schedule_publication: fuso obrigatório; feliz agenda', async () => {
    const s = await setup()
    const bad = await call('schedule_publication', { card_id: s.cardId, planned_for: '2026-12-01T18:00:00' }, s.u)
    expect(bad._meta.code).toBe('invalid_args')
    const ok = await call('schedule_publication', { card_id: s.cardId, planned_for: inHoursSp(2) }, s.u)
    expect(ok.structuredContent).toMatchObject({ publish_status: 'scheduled', card_id: s.cardId })
  })

  it('publish_now sem conexão: erro sem structuredContent', async () => {
    const s = await setup({ connect: false })
    const res = await call('publish_now', { card_id: s.cardId }, s.u)
    expect(res.isError).toBe(true)
    expect(res._meta.code).toBe('not_connected')
    expect(res.structuredContent).toBeUndefined()
  })

  it('publish_now feliz e cancel_publication', async () => {
    const s = await setup()
    const res = await call('publish_now', { card_id: s.cardId }, s.u)
    expect(res.structuredContent).toMatchObject({ publish_status: 'publishing', job_id: expect.any(String) })
    const other = await setup()
    await call('schedule_publication', { card_id: other.cardId, planned_for: inHoursSp(3) }, other.u)
    const cancel = await call('cancel_publication', { card_id: other.cardId }, other.u)
    expect(cancel.structuredContent).toMatchObject({ publish_status: 'none' })
  })

  it('publish_now não aceita force: depois de publish_unconfirmed só a pessoa libera, no app', async () => {
    const t = TOOLS.find((x) => x.name === 'publish_now')!
    expect(Object.keys((t.input as unknown as { shape: Record<string, unknown> }).shape)).toEqual(['card_id'])
    const s = await setup()
    await adminSql`update pipeline_card set publish_status = 'failed', publish_error_code = 'publish_unconfirmed' where id = ${s.cardId}`
    const res = await call('publish_now', { card_id: s.cardId, force: true }, s.u)
    expect(res.isError).toBe(true)
    expect(res._meta.code).toBe('conflict')
    expect(res._meta.detail).toMatch(/no app/)
    const [c] = await adminSql`select publish_status from pipeline_card where id = ${s.cardId}`
    expect(c!.publish_status).toBe('failed')
  })

  it('anotações e descrição pedem confirmação', () => {
    const t = (n: string) => TOOLS.find((x) => x.name === n)!
    expect(t('publish_now').annotations).toMatchObject({ destructiveHint: true, openWorldHint: true })
    expect(t('publish_now').description).toContain(CONFIRM_PUBLISH)
    expect(t('schedule_publication').annotations).toMatchObject({ openWorldHint: true, idempotentHint: true })
    expect(t('schedule_publication').description).toContain(CONFIRM_PUBLISH)
    expect(t('cancel_publication').annotations.idempotentHint).toBe(true)
    expect(t('list_card_media').annotations.readOnlyHint).toBe(true)
  })

  it('get_pipeline_card e list_pipeline trazem a publicação; filtro publish_status', async () => {
    const s = await setup()
    await call('schedule_publication', { card_id: s.cardId, planned_for: inHoursSp(2) }, s.u)
    const card = await call('get_pipeline_card', { card_id: s.cardId }, s.u)
    expect(card.structuredContent).toMatchObject({ publish: { status: 'scheduled', auto_publish: true }, media_count: 1 })
    const list = await call('list_pipeline', { publish_status: 'scheduled' }, s.u)
    expect((list.structuredContent.cards as { id: string }[]).map((c) => c.id)).toEqual([s.cardId])
    const none = await call('list_pipeline', { publish_status: 'failed' }, s.u)
    expect(none.structuredContent.cards).toEqual([])
  })

  it('get_workspace traz as conexões sem segredo', async () => {
    const s = await setup()
    const res = await call('get_workspace', {}, s.u)
    expect(res.structuredContent.connections).toEqual([
      { platform: 'instagram', status: 'active', username: 'conta', can_publish: true, expires_at: expect.any(String), expiring_soon: true },
    ])
    expect(JSON.stringify(res)).not.toContain('v1.segredo')
  })

  it('o playbook planejar_semana termina oferecendo schedule_publication', async () => {
    const res = await runTool(TOOLS.find((t) => t.name === 'get_playbook')!, { name: 'planejar_semana' }, {
      deps: { sql, jobs },
      userId: randomUUID(),
      isPlatformAdmin: false,
      clientName: null,
      clientId: 'x',
    })
    expect(JSON.stringify(res)).toContain('schedule_publication')
  })
})
