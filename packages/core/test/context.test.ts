import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers, makePlatformAdmin } from '@repo/db/testing'
import { resolveRequestContext } from '../src/index.js'

let sql: Sql
let a: { userId: string; companyId: string }
let b: { userId: string; companyId: string }
let admin: { userId: string; companyId: string }
const created: string[] = []

async function user() {
  const u = await createTestUser()
  created.push(u.userId)
  return u
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await user()
  b = await user()
  admin = await user()
  await makePlatformAdmin(admin.userId)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

const base = { action: 'GET /v1/me', origin: 'api' as const }

describe('resolveRequestContext', () => {
  it('membro de uma company, sem header → essa company', async () => {
    const ctx = await resolveRequestContext(sql, { ...base, userId: a.userId })
    expect(ctx).toEqual({
      userId: a.userId,
      companyId: a.companyId,
      isPlatformAdmin: false,
      actingAsAdmin: false,
      origin: 'api',
      originDetail: null,
    })
  })

  it('header com company própria → ok, actingAsAdmin false', async () => {
    const ctx = await resolveRequestContext(sql, {
      ...base,
      userId: a.userId,
      requestedCompanyId: a.companyId,
      originDetail: 'web',
    })
    expect(ctx.companyId).toBe(a.companyId)
    expect(ctx.actingAsAdmin).toBe(false)
    expect(ctx.originDetail).toBe('web')
  })

  it('header com company alheia → forbidden', async () => {
    await expect(
      resolveRequestContext(sql, { ...base, userId: a.userId, requestedCompanyId: b.companyId }),
    ).rejects.toMatchObject({ code: 'forbidden', name: 'ContextError' })
  })

  it('header com uuid inexistente ou inválido → forbidden', async () => {
    await expect(
      resolveRequestContext(sql, {
        ...base,
        userId: a.userId,
        requestedCompanyId: '00000000-0000-4000-8000-000000000000',
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    await expect(
      resolveRequestContext(sql, { ...base, userId: a.userId, requestedCompanyId: 'nao-e-uuid' }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    await expect(
      resolveRequestContext(sql, {
        ...base,
        userId: admin.userId,
        requestedCompanyId: '00000000-0000-4000-8000-000000000000',
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('superadmin com company alheia → actingAsAdmin true e grava admin_access_log', async () => {
    const ctx = await resolveRequestContext(sql, {
      ...base,
      userId: admin.userId,
      requestedCompanyId: b.companyId,
    })
    expect(ctx).toMatchObject({ companyId: b.companyId, isPlatformAdmin: true, actingAsAdmin: true })
    const [row] = await adminSql<{ n: number }[]>`
      select count(*)::int as n from public.admin_access_log
      where company_id = ${b.companyId} and action = 'GET /v1/me' and admin_profile_id = ${admin.userId}`
    expect(row?.n).toBe(1)
  })

  it('superadmin com company alheia e logAccess false → age como admin sem gravar log', async () => {
    const ctx = await resolveRequestContext(sql, {
      ...base,
      action: 'GET /v1/posts',
      userId: admin.userId,
      requestedCompanyId: b.companyId,
      logAccess: false,
    })
    expect(ctx).toMatchObject({ companyId: b.companyId, actingAsAdmin: true })
    const [row] = await adminSql<{ n: number }[]>`
      select count(*)::int as n from public.admin_access_log
      where company_id = ${b.companyId} and action = 'GET /v1/posts' and admin_profile_id = ${admin.userId}`
    expect(row?.n).toBe(0)
  })

  it('superadmin sem header usa só as companies de que é membro', async () => {
    const ctx = await resolveRequestContext(sql, { ...base, userId: admin.userId })
    expect(ctx).toMatchObject({ companyId: admin.companyId, isPlatformAdmin: true, actingAsAdmin: false })
  })

  it('membro de duas companies sem header → company_required', async () => {
    const u = await user()
    await adminSql`insert into public.company_user (company_id, profile_id, role) values (${a.companyId}, ${u.userId}, 'member')`
    await expect(resolveRequestContext(sql, { ...base, userId: u.userId })).rejects.toMatchObject({
      code: 'company_required',
    })
  })

  it('usuário sem company → no_company', async () => {
    const u = await user()
    await adminSql`delete from public.company_user where profile_id = ${u.userId}`
    await expect(resolveRequestContext(sql, { ...base, userId: u.userId })).rejects.toMatchObject({
      code: 'no_company',
    })
  })
})
