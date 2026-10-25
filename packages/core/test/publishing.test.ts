import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, creatorFor, databaseUrl, deleteTestUsers, makePlatformAdmin } from '@repo/db/testing'
import {
  ActionError,
  cancelPublication,
  deletePipelineCard,
  publishNow,
  schedulePublication,
  updatePipelineCard,
  createCardMediaUpload,
  type ActionDeps,
  type JobsPort,
  type RequestContext,
} from '../src/index.js'

type U = { userId: string; companyId: string }
let sql: Sql
const created: string[] = []
const calls: { method: string; args: any }[] = []

class PublishStateError extends Error {
  constructor(readonly reason: 'wrong_state' | 'unconfirmed') {
    super(reason)
    this.name = 'PublishStateError'
  }
}

/** Port que imita as transições do @repo/jobs direto no banco (o core não importa o jobs). */
const jobs = new Proxy({} as JobsPort, {
  get: (_t, method: string) => async (a: any) => {
    calls.push({ method, args: a })
    if (method === 'requestPublish') {
      const rows = await adminSql`
        update pipeline_card set publish_status = 'publishing', publish_error_code = null
        where id = ${a.cardId} and publish_status in ('none', 'scheduled', 'failed') returning id`
      if (rows.length === 0) throw new PublishStateError('wrong_state')
      return { jobId: randomUUID() }
    }
    if (method === 'schedulePublish') {
      await adminSql`update pipeline_card set publish_status = 'scheduled', auto_publish = true, planned_for = ${a.plannedFor}
        where id = ${a.cardId}`
      return
    }
    if (method === 'cancelPublish') {
      await adminSql`update pipeline_card set publish_status = 'none', auto_publish = false where id = ${a.cardId}`
      return
    }
    return { jobId: randomUUID() }
  },
})
const deps = (): ActionDeps => ({
  sql,
  jobs,
  media: { createUploadUrl: async () => ({ url: 'u', token: 't', expiresAt: new Date() }), stat: async () => null, remove: async () => {} },
})

beforeAll(() => {
  sql = createSql(databaseUrl)
})
afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

async function user(): Promise<U> {
  const u = await createTestUser()
  created.push(u.userId)
  return u
}
const ctxOf = (u: U, companyId = u.companyId, admin = false): RequestContext => ({
  userId: u.userId,
  companyId,
  isPlatformAdmin: admin,
  actingAsAdmin: admin,
  origin: 'web',
  originDetail: null,
})
const codeOf = async (p: Promise<unknown>) => ((await p.catch((e) => e)) as ActionError).code
const detailOf = async (p: Promise<unknown>) => ((await p.catch((e) => e)) as ActionError).detail
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString()

/** Company com conta própria, conexão (opcional), card de reel e (opcional) vídeo pronto. */
async function setup(o: { platform?: 'instagram' | 'linkedin'; connect?: 'ok' | 'expired' | 'no_scope' | false; video?: boolean; expiresIn?: string } = {}) {
  const platform = o.platform ?? 'instagram'
  const u = await user()
  const [acc] = await adminSql<{ id: string }[]>`
    insert into account (company_id, creator_id, kind, platform, handle, origin)
    values (${u.companyId}, ${await creatorFor(u.companyId, 'own')}, 'own', ${platform}, 'conta', 'web') returning id`
  if (o.connect !== false) {
    const scope = platform === 'instagram' ? 'instagram_business_content_publish' : 'w_member_social'
    await adminSql`
      insert into platform_connection (company_id, platform, account_id, external_user_id, scopes, token_ciphertext,
        expires_at, origin)
      values (${u.companyId}, ${platform}, ${acc!.id}, 'x', ${o.connect === 'no_scope' ? [] : [scope]}, 'v1.x',
        ${o.connect === 'expired' ? inHours(-1) : inHours(o.expiresIn ? Number(o.expiresIn) : 24 * 50)}, 'web')`
  }
  const format = platform === 'instagram' ? 'reel' : 'text'
  const content = platform === 'instagram' ? { caption: 'Legenda' } : { hook: 'Gancho' }
  const [c] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, content, origin)
    values (${u.companyId}, 'Card', ${platform}, ${format}, ${adminSql.json(content as never)}, 'web') returning id`
  if (o.video !== false && platform === 'instagram') {
    await adminSql`
      insert into card_media (company_id, card_id, kind, path, mime, bytes, duration_seconds, status, origin)
      values (${u.companyId}, ${c!.id}, 'video', ${`${u.companyId}/${c!.id}/v.mp4`}, 'video/mp4', 100, 30, 'ready', 'web')`
  }
  return { u, cardId: c!.id, accountId: acc!.id }
}

describe('schedulePublication', () => {
  it('sem conexão, vencida ou sem permissão → not_connected', async () => {
    for (const connect of [false, 'expired', 'no_scope'] as const) {
      const s = await setup({ connect })
      expect(await codeOf(schedulePublication(deps(), ctxOf(s.u), s.cardId, { plannedFor: inHours(2) }))).toBe('not_connected')
    }
  })

  it('LinkedIn conectado antes de achar o perfil → not_connected pedindo para confirmar o perfil', async () => {
    const s = await setup({ platform: 'linkedin' })
    await adminSql`update platform_connection set account_id = null, profile_status = 'needs_confirmation' where company_id = ${s.u.companyId}`
    await adminSql`delete from account where id = ${s.accountId}`
    const p = schedulePublication(deps(), ctxOf(s.u), s.cardId, { plannedFor: inHours(2) })
    expect(await detailOf(p)).toBe('confirme seu perfil do LinkedIn em Conexões → Minhas redes no app')
  })

  it('reel sem vídeo → not_publishable com o problema', async () => {
    const s = await setup({ video: false })
    const p = schedulePublication(deps(), ctxOf(s.u), s.cardId, { plannedFor: inHours(2) })
    expect(await detailOf(p)).toBe('o reel precisa de 1 vídeo')
  })

  it('janela de 2 min a 90 dias; sem data → invalid_body', async () => {
    const s = await setup()
    const at = (ms: number) => new Date(Date.now() + ms).toISOString()
    expect(await codeOf(schedulePublication(deps(), ctxOf(s.u), s.cardId, { plannedFor: at(60_000) }))).toBe('invalid_body')
    expect(await codeOf(schedulePublication(deps(), ctxOf(s.u), s.cardId, { plannedFor: at(91 * 86_400_000) }))).toBe('invalid_body')
    expect(await codeOf(schedulePublication(deps(), ctxOf(s.u), s.cardId))).toBe('invalid_body')
  })

  it('feliz agenda; usa o planned_for do card quando não vem data', async () => {
    const s = await setup()
    await adminSql`update pipeline_card set planned_for = ${inHours(3)} where id = ${s.cardId}`
    const r = await schedulePublication(deps(), ctxOf(s.u), s.cardId)
    expect(r.card.publishStatus).toBe('scheduled')
    expect(r.warnings).toEqual([])
  })

  it('token que vence antes do horário gera aviso', async () => {
    const s = await setup({ platform: 'linkedin', expiresIn: '5' })
    const r = await schedulePublication(deps(), ctxOf(s.u), s.cardId, { plannedFor: inHours(48) })
    expect(r.warnings[0]).toMatch(/^o token do LinkedIn vence em \d\d\/\d\d, antes do horário: reconecte até lá$/)
  })

  it('superadmin agenda no workspace alheio', async () => {
    const admin = await user()
    await makePlatformAdmin(admin.userId)
    const s = await setup()
    const r = await schedulePublication(deps(), ctxOf(admin, s.u.companyId, true), s.cardId, { plannedFor: inHours(2) })
    expect(r.card.publishStatus).toBe('scheduled')
  })
})

describe('publishNow e cancelPublication', () => {
  it('publica, recusa a segunda vez e não cancela publicando', async () => {
    const s = await setup()
    calls.length = 0
    const r = await publishNow(deps(), ctxOf(s.u), s.cardId)
    expect(r.jobId).toEqual(expect.any(String))
    expect(calls.find((c) => c.method === 'requestPublish')!.args).toMatchObject({ accountId: s.accountId, force: false })
    expect(await codeOf(publishNow(deps(), ctxOf(s.u), s.cardId))).toBe('conflict')
    expect(await codeOf(cancelPublication(deps(), ctxOf(s.u), s.cardId))).toBe('conflict')
  })

  it('publish_unconfirmed só com force', async () => {
    const s = await setup()
    await adminSql`update pipeline_card set publish_status = 'failed', publish_error_code = 'publish_unconfirmed' where id = ${s.cardId}`
    expect(await detailOf(publishNow(deps(), ctxOf(s.u), s.cardId))).toMatch(/confira no seu perfil/)
    const r = await publishNow(deps(), ctxOf(s.u), s.cardId, { force: true })
    expect(r.card.publishStatus).toBe('publishing')
  })

  it('cancelar agendado', async () => {
    const s = await setup()
    await schedulePublication(deps(), ctxOf(s.u), s.cardId, { plannedFor: inHours(2) })
    expect((await cancelPublication(deps(), ctxOf(s.u), s.cardId)).card.publishStatus).toBe('none')
  })
})

describe('travas do card', () => {
  it('publicando: não edita, não apaga, não sobe mídia', async () => {
    const s = await setup()
    await adminSql`update pipeline_card set publish_status = 'publishing' where id = ${s.cardId}`
    expect(await codeOf(updatePipelineCard(deps(), ctxOf(s.u), s.cardId, { title: 'x' }))).toBe('conflict')
    expect(await codeOf(deletePipelineCard(deps(), ctxOf(s.u), s.cardId))).toBe('conflict')
    expect(
      await codeOf(createCardMediaUpload(deps(), ctxOf(s.u), s.cardId, { kind: 'image', mime: 'image/jpeg', bytes: 10 })),
    ).toBe('conflict')
  })

  it('agendado: tirar a data pede para cancelar antes', async () => {
    const s = await setup()
    await schedulePublication(deps(), ctxOf(s.u), s.cardId, { plannedFor: inHours(2) })
    expect(await detailOf(updatePipelineCard(deps(), ctxOf(s.u), s.cardId, { plannedFor: null }))).toBe(
      'cancele o agendamento antes de tirar a data',
    )
    const ok = await updatePipelineCard(deps(), ctxOf(s.u), s.cardId, { title: 'Novo título' })
    expect(ok.publishStatus).toBe('scheduled')
  })

  it('agendado: mudar a data respeita de 2 min a 90 dias', async () => {
    const s = await setup()
    await schedulePublication(deps(), ctxOf(s.u), s.cardId, { plannedFor: inHours(2) })
    const at = (ms: number) => new Date(Date.now() + ms).toISOString()
    for (const when of [at(-60_000), at(30_000), at(91 * 86_400_000)]) {
      const err = (await updatePipelineCard(deps(), ctxOf(s.u), s.cardId, { plannedFor: when }).catch((e) => e)) as ActionError
      expect(err.code).toBe('invalid_body')
      expect(err.detail).toMatch(/schedule_publication|agende/)
    }
    const [before] = await adminSql`select planned_for from pipeline_card where id = ${s.cardId}`
    const moved = await updatePipelineCard(deps(), ctxOf(s.u), s.cardId, { plannedFor: inHours(5) })
    expect(moved.plannedFor!.getTime()).toBeGreaterThan(new Date(before!.planned_for).getTime())
    expect(moved.publishStatus).toBe('scheduled')
  })

  it('não agendado: a data do calendário continua livre (passado inclusive)', async () => {
    const s = await setup()
    const past = new Date(Date.now() - 86_400_000).toISOString()
    const r = await updatePipelineCard(deps(), ctxOf(s.u), s.cardId, { plannedFor: past })
    expect(r.plannedFor!.toISOString()).toBe(past)
  })
})
