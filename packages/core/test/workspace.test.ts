import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import {
  ActionError,
  deleteCompany,
  updateCompany,
  updateProfile,
  type ActionDeps,
  type JobsPort,
  type RequestContext,
} from '../src/index.js'

type U = { userId: string; companyId: string }

let sql: Sql
let deps: ActionDeps
const created: string[] = []

// Nada aqui enfileira: um port que falha se for chamado.
const noJobs = new Proxy({} as JobsPort, {
  get: () => () => Promise.reject(new Error('workspace não enfileira')),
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

async function user(opts: { companyName?: string } = {}): Promise<U> {
  const u = await createTestUser(opts)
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

describe('updateCompany', () => {
  it('updateCompany grava name e niche; name vazio → invalid_body', async () => {
    const u = await user({ companyName: 'Antes' })

    const row = await updateCompany(deps, ctxOf(u), { name: '  Estúdio Novo ', niche: ' IA para criadores ' })
    expect(row).toMatchObject({ id: u.companyId, name: 'Estúdio Novo', niche: 'IA para criadores' })

    // Só niche: o name fica; niche vazio vira nulo.
    expect(await updateCompany(deps, ctxOf(u), { niche: '  ' })).toMatchObject({ name: 'Estúdio Novo', niche: null })
    expect(await updateCompany(deps, ctxOf(u), { niche: 'Fitness' })).toMatchObject({ niche: 'Fitness' })
    expect(await updateCompany(deps, ctxOf(u), { niche: null })).toMatchObject({ niche: null })

    await expectActionError(updateCompany(deps, ctxOf(u), { name: '   ' }), 'invalid_body')
    await expectActionError(updateCompany(deps, ctxOf(u), {}), 'invalid_body')
    const [db] = await adminSql`select name from public.company where id = ${u.companyId}`
    expect(db!.name).toBe('Estúdio Novo')
  })

  it('membro sem papel owner/admin não edita a company → not_found', async () => {
    const owner = await user({ companyName: 'Da Dona' })
    const member = await user()
    await adminSql`
      insert into public.company_user (company_id, profile_id, role)
      values (${owner.companyId}, ${member.userId}, 'member')
    `
    await expectActionError(
      updateCompany(deps, { ...ctxOf(member), companyId: owner.companyId }, { name: 'Invadida' }),
      'not_found',
    )
    const [db] = await adminSql`select name from public.company where id = ${owner.companyId}`
    expect(db!.name).toBe('Da Dona')
  })
})

describe('deleteCompany', () => {
  it('owner apaga a company com os dados dela e ganha um projeto novo e vazio; os membros também', async () => {
    const owner = await user({ companyName: 'Some' })
    const member = await user()
    await adminSql`
      insert into public.company_user (company_id, profile_id, role)
      values (${owner.companyId}, ${member.userId}, 'member')
    `
    // O membro tem a própria company: não ganha outra.
    const [b] = await adminSql<{ count: number }[]>`select count(*)::int from public.company_user where profile_id = ${member.userId}`
    const before = b!.count
    await adminSql`insert into public.business_profile (company_id) values (${owner.companyId}) on conflict do nothing`

    const { nextCompanyId } = await deleteCompany(deps, ctxOf(owner))
    expect(nextCompanyId).not.toBe(owner.companyId)

    const [gone] = await adminSql`select count(*)::int from public.company where id = ${owner.companyId}`
    expect(gone!.count).toBe(0)
    const [bp] = await adminSql`select count(*)::int from public.business_profile where company_id = ${owner.companyId}`
    expect(bp!.count).toBe(0)
    const [mine] = await adminSql`
      select c.name, cu.role from public.company_user cu join public.company c on c.id = cu.company_id
      where cu.profile_id = ${owner.userId}
    `
    expect(mine).toMatchObject({ role: 'owner' })
    const [a] = await adminSql<{ count: number }[]>`select count(*)::int from public.company_user where profile_id = ${member.userId}`
    const after = a!.count
    expect(after).toBe(before - 1)
  })

  it('membro que não é owner não apaga → forbidden', async () => {
    const owner = await user({ companyName: 'Fica' })
    const member = await user()
    await adminSql`
      insert into public.company_user (company_id, profile_id, role)
      values (${owner.companyId}, ${member.userId}, 'admin')
    `
    await expectActionError(deleteCompany(deps, { ...ctxOf(member), companyId: owner.companyId }), 'forbidden')
    const [db] = await adminSql`select count(*)::int from public.company where id = ${owner.companyId}`
    expect(db!.count).toBe(1)
  })
})

describe('updateProfile', () => {
  it('grava o nome do próprio perfil; nome vazio → invalid_body', async () => {
    const u = await user()
    expect(await updateProfile(deps, ctxOf(u), { name: ' Gabriel ' })).toMatchObject({ id: u.userId, name: 'Gabriel' })
    await expectActionError(updateProfile(deps, ctxOf(u), { name: '' }), 'invalid_body')
  })
})

