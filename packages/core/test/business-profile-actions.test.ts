import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers, makePlatformAdmin } from '@repo/db/testing'
import {
  ActionError,
  EMPTY_BUSINESS_PROFILE,
  getBusinessProfile,
  regenerateVoiceGuide,
  updateBusinessProfile,
  type ActionDeps,
  type JobsPort,
  type RequestContext,
} from '../src/index.js'

type U = { userId: string; companyId: string }

let sql: Sql
let deps: ActionDeps
const created: string[] = []

const noJobs = new Proxy({} as JobsPort, {
  get: () => () => Promise.reject(new Error('perfil de negócio não enfileira')),
})

beforeAll(() => {
  sql = createSql(databaseUrl)
  deps = { sql, jobs: noJobs }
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

const ctxOf = (u: U): RequestContext => ({
  userId: u.userId,
  companyId: u.companyId,
  isPlatformAdmin: false,
  actingAsAdmin: false,
  origin: 'web',
  originDetail: null,
})

async function expectActionError(p: Promise<unknown>, code: ActionError['code']) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  )
  expect(err).toBeInstanceOf(ActionError)
  expect((err as ActionError).code).toBe(code)
}

describe('business profile actions', () => {
  it('empty profile when no row', async () => {
    const u = await user()
    expect(await getBusinessProfile(deps, ctxOf(u))).toEqual({ ...EMPTY_BUSINESS_PROFILE, niche: null })
  })

  it('creates row and returns it', async () => {
    const u = await user()
    const p = await updateBusinessProfile(deps, ctxOf(u), { what_you_do: 'Ensino IA', tones: ['Direto'] })
    expect(p.what_you_do).toBe('Ensino IA')
    expect(p.tones).toEqual(['Direto'])
    expect(p.updated_at).not.toBeNull()
    expect(await getBusinessProfile(deps, ctxOf(u))).toEqual(p)
  })

  it('keeps fields not in the patch', async () => {
    const u = await user()
    await updateBusinessProfile(deps, ctxOf(u), { what_you_do: 'A' })
    const p = await updateBusinessProfile(deps, ctxOf(u), { audience: 'B' })
    expect(p).toMatchObject({ what_you_do: 'A', audience: 'B' })
  })

  it('niche goes to company', async () => {
    const u = await user()
    const p = await updateBusinessProfile(deps, ctxOf(u), { niche: ' IA ' })
    expect(p.niche).toBe('IA')
    const [c] = await adminSql`select niche from public.company where id = ${u.companyId}`
    expect(c?.niche).toBe('IA')
    const rows = await adminSql`select 1 from public.business_profile where company_id = ${u.companyId}`
    expect(rows).toHaveLength(0)
  })

  it('rejects empty and invalid patches', async () => {
    const u = await user()
    await expectActionError(updateBusinessProfile(deps, ctxOf(u), {}), 'invalid_body')
    await expectActionError(updateBusinessProfile(deps, ctxOf(u), { stage: 'x' } as never), 'invalid_body')
  })

  it('isolated between companies', async () => {
    const a = await user()
    const b = await user()
    await updateBusinessProfile(deps, ctxOf(a), { what_you_do: 'A' })
    expect((await getBusinessProfile(deps, ctxOf(b))).what_you_do).toBeNull()
  })

  it('platform admin writes to the acting company', async () => {
    const admin = await user()
    const b = await user()
    await makePlatformAdmin(admin.userId)
    const ctx: RequestContext = { ...ctxOf(admin), companyId: b.companyId, isPlatformAdmin: true, actingAsAdmin: true }
    await updateBusinessProfile(deps, ctx, { what_you_do: 'Do B' })
    const rows = await adminSql`select company_id from public.business_profile where what_you_do = 'Do B'`
    expect(rows.map((r) => r.company_id)).toEqual([b.companyId])
    expect((await getBusinessProfile(deps, ctxOf(admin))).what_you_do).toBeNull()
  })

  it('voice_guide in the patch is saved as manual, with updated_at and updated_by', async () => {
    const u = await user()
    const p = await updateBusinessProfile(deps, ctxOf(u), { voice_guide: 'Fala direto.' })
    expect(p).toMatchObject({ voice_guide: 'Fala direto.', voice_guide_source: 'manual' })
    expect(p.voice_guide_updated_at).not.toBeNull()
    const [row] = await adminSql`select updated_by from business_profile where company_id = ${u.companyId}`
    expect(row!.updated_by).toBe(u.userId)
  })

  it('voice_guide null or blank clears it and the source', async () => {
    const u = await user()
    await updateBusinessProfile(deps, ctxOf(u), { voice_guide: 'Fala direto.' })
    const p = await updateBusinessProfile(deps, ctxOf(u), { voice_guide: null })
    expect(p).toMatchObject({ voice_guide: null, voice_guide_source: null })
    await updateBusinessProfile(deps, ctxOf(u), { voice_guide: 'de novo' })
    const q = await updateBusinessProfile(deps, ctxOf(u), { voice_guide: '   ' })
    expect(q).toMatchObject({ voice_guide: null, voice_guide_source: null })
  })

  it('voice_guide over 4000 → invalid_body', async () => {
    const u = await user()
    await expectActionError(updateBusinessProfile(deps, ctxOf(u), { voice_guide: 'x'.repeat(4001) }), 'invalid_body')
  })

  it('regenerateVoiceGuide sets source auto and enqueues with the request origin', async () => {
    const u = await user()
    await updateBusinessProfile(deps, ctxOf(u), { voice_guide: 'meu' })
    const calls: unknown[] = []
    const jobs = {
      enqueueVoiceGuide: async (a: unknown) => {
        calls.push(a)
        return { jobId: 'job-1' }
      },
    } as unknown as JobsPort
    const res = await regenerateVoiceGuide({ sql, jobs }, { ...ctxOf(u), originDetail: 'Claude' })
    expect(res).toEqual({ jobId: 'job-1' })
    expect(calls).toEqual([{ companyId: u.companyId, origin: 'web', originDetail: 'Claude', createdBy: u.userId }])
    const p = await getBusinessProfile(deps, ctxOf(u))
    expect(p).toMatchObject({ voice_guide: 'meu', voice_guide_source: 'auto' })
  })

  it('regenerateVoiceGuide creates the row when missing', async () => {
    const u = await user()
    const jobs = { enqueueVoiceGuide: async () => ({ jobId: 'j' }) } as unknown as JobsPort
    await regenerateVoiceGuide({ sql, jobs }, ctxOf(u))
    const [row] = await adminSql`select voice_guide_source, voice_guide from business_profile where company_id = ${u.companyId}`
    // Sem guia, a fonte fica nula (o resumo do workspace não diz "automático" sem texto).
    expect(row).toMatchObject({ voice_guide_source: null, voice_guide: null })
  })

  it('regenerateVoiceGuide com um voice_guide já na fila ou rodando devolve o mesmo job, sem outro', async () => {
    const u = await user()
    const [existing] = await adminSql<{ id: string }[]>`
      insert into job (company_id, kind, origin, status) values (${u.companyId}, 'voice_guide', 'web', 'running') returning id`
    let calls = 0
    const jobs = { enqueueVoiceGuide: async () => (calls++, { jobId: 'novo' }) } as unknown as JobsPort
    expect(await regenerateVoiceGuide({ sql, jobs }, ctxOf(u))).toEqual({ jobId: existing!.id })
    expect(calls).toBe(0)
  })
})
