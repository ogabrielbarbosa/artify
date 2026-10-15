import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import {
  ActionError,
  setSubredditActive,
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

async function insertSubreddit(u: U): Promise<string> {
  const [row] = await adminSql<{ id: string }[]>`
    insert into public.subreddit (company_id, name, origin)
    values (${u.companyId}, ${`sub${randomUUID().slice(0, 8)}`}, 'web')
    returning id
  `
  return row!.id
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

describe('updateProfile', () => {
  it('grava o nome do próprio perfil; nome vazio → invalid_body', async () => {
    const u = await user()
    expect(await updateProfile(deps, ctxOf(u), { name: ' Gabriel ' })).toMatchObject({ id: u.userId, name: 'Gabriel' })
    await expectActionError(updateProfile(deps, ctxOf(u), { name: '' }), 'invalid_body')
  })
})

describe('setSubredditActive', () => {
  it('liga e desliga um subreddit da company', async () => {
    const u = await user()
    const id = await insertSubreddit(u)
    expect(await setSubredditActive(deps, ctxOf(u), id, false)).toMatchObject({ id, isActive: false })
    expect(await setSubredditActive(deps, ctxOf(u), id, true)).toMatchObject({ id, isActive: true })
  })

  it('setSubredditActive de outra company → not_found', async () => {
    const a = await user()
    const b = await user()
    const theirs = await insertSubreddit(b)
    await expectActionError(setSubredditActive(deps, ctxOf(a), theirs, false), 'not_found')
    await expectActionError(setSubredditActive(deps, ctxOf(a), 'nao-e-uuid', false), 'not_found')
    const [row] = await adminSql`select is_active from public.subreddit where id = ${theirs}`
    expect(row!.is_active).toBe(true)
  })
})
