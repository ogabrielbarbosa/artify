import { afterAll, describe, expect, it, vi } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import type { LinkedInCandidate, LinkedInProfileSearch } from '@repo/integrations'
import { matchLinkedInProfile } from '../src/connections/match-linkedin.js'
import { attachConnectionAccount } from '../src/connections/store.js'
import { endTestSql, fakeDeps, testSql } from './fakes.js'
import { created, insertAccount, newCompany } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

const photo = (id: string, size = 100) =>
  `https://media.licdn.com/dms/image/v2/${id}/profile-displayphoto-shrink_${size}_${size}/0/1?e=1&v=beta&t=x`
const cand = (handle: string, photoId: string | null): LinkedInCandidate => ({
  handle,
  name: 'Gabriel Barbosa',
  headline: `cargo de ${handle}`,
  location: 'Brasil',
  photo: photoId ? photo(photoId, 800) : null,
})

async function pendingConnection(o: { name?: string; picture?: string | null; status?: string } = {}) {
  const u = await newCompany()
  const [row] = await adminSql<{ id: string }[]>`
    insert into platform_connection (company_id, platform, account_id, external_user_id, display_name, picture_url,
      profile_status, token_ciphertext, token_key_id, connected_by, origin, origin_detail)
    values (${u.companyId}, 'linkedin', null, 'sub-1', ${o.name ?? 'Gabriel Barbosa'},
      ${o.picture === undefined ? photo('MINHA') : o.picture}, ${o.status ?? 'searching'}, 'v1.k.iv.ct.tag', 'k',
      ${u.userId}, 'web', 'linkedin_oauth')
    returning id`
  return { u, connectionId: row!.id }
}

const conn = async (id: string) =>
  (await adminSql<{ profile_status: string | null; profile_candidates: unknown; account_id: string | null }[]>`
    select profile_status, profile_candidates, account_id from platform_connection where id = ${id}`)[0]

function deps(found: LinkedInCandidate[] | Error, attach = vi.fn(async () => {})) {
  const searchByName = vi.fn<LinkedInProfileSearch['searchByName']>(async () => {
    if (found instanceof Error) throw found
    return found
  })
  return { d: fakeDeps({ linkedinSearch: { searchByName }, attachLinkedInProfile: attach }), searchByName, attach }
}

describe('matchLinkedInProfile', () => {
  it('um candidato com a mesma foto → liga a conta pelo caso de uso', async () => {
    const { u, connectionId } = await pendingConnection({ name: 'Gabriel Barbosa Silva' })
    const { d, searchByName, attach } = deps([cand('outro', 'OUTRA'), cand('gabriel-dev', 'MINHA'), cand('sem-foto', null)])
    await matchLinkedInProfile(d, { connectionId, companyId: u.companyId })
    expect(searchByName).toHaveBeenCalledWith({ firstName: 'Gabriel', lastName: 'Barbosa Silva' })
    expect(attach).toHaveBeenCalledWith({ companyId: u.companyId, userId: u.userId, handle: 'gabriel-dev' })
  })

  it('nenhum bate → needs_confirmation com até 3 candidatos', async () => {
    const { u, connectionId } = await pendingConnection()
    const { d, attach } = deps([cand('a', 'X1'), cand('b', 'X2'), cand('c', null), cand('d', 'X3')])
    await matchLinkedInProfile(d, { connectionId, companyId: u.companyId })
    expect(attach).not.toHaveBeenCalled()
    const c = await conn(connectionId)
    expect(c!.profile_status).toBe('needs_confirmation')
    expect((c!.profile_candidates as LinkedInCandidate[]).map((x) => x.handle)).toEqual(['a', 'b', 'c'])
  })

  it('dois com a mesma foto → não escolhe; os que bateram vêm primeiro', async () => {
    const { u, connectionId } = await pendingConnection()
    const { d, attach } = deps([cand('x', 'X1'), cand('a', 'MINHA'), cand('b', 'MINHA')])
    await matchLinkedInProfile(d, { connectionId, companyId: u.companyId })
    expect(attach).not.toHaveBeenCalled()
    expect(((await conn(connectionId))!.profile_candidates as LinkedInCandidate[]).map((x) => x.handle)).toEqual(['a', 'b', 'x'])
  })

  it('sem foto no OAuth → nunca liga sozinho', async () => {
    const { u, connectionId } = await pendingConnection({ picture: null })
    const { d, attach } = deps([cand('a', null)])
    await matchLinkedInProfile(d, { connectionId, companyId: u.companyId })
    expect(attach).not.toHaveBeenCalled()
    expect((await conn(connectionId))!.profile_status).toBe('needs_confirmation')
  })

  it('Apify falhando → needs_confirmation sem candidatos (só colar link)', async () => {
    const { u, connectionId } = await pendingConnection()
    const { d } = deps(new Error('apify fora'))
    await matchLinkedInProfile(d, { connectionId, companyId: u.companyId })
    expect(await conn(connectionId)).toMatchObject({ profile_status: 'needs_confirmation', profile_candidates: [] })
  })

  it('o caso de uso recusa (ex.: perfil em Inspiração) → needs_confirmation', async () => {
    const { u, connectionId } = await pendingConnection()
    const err = Object.assign(new Error('account_exists'), { code: 'account_exists' })
    const { d } = deps([cand('gabriel-dev', 'MINHA')], vi.fn(async () => Promise.reject(err)))
    await matchLinkedInProfile(d, { connectionId, companyId: u.companyId })
    expect((await conn(connectionId))!.profile_status).toBe('needs_confirmation')
  })

  it('conexão que não está searching (ou outra company) → não faz nada', async () => {
    const { u, connectionId } = await pendingConnection({ status: 'needs_confirmation' })
    const { d, searchByName } = deps([cand('a', 'MINHA')])
    await matchLinkedInProfile(d, { connectionId, companyId: u.companyId })
    const other = await newCompany()
    await matchLinkedInProfile(d, { connectionId, companyId: other.companyId })
    expect(searchByName).not.toHaveBeenCalled()
  })

  it('nome de uma palavra → sobrenome vazio', async () => {
    const { u, connectionId } = await pendingConnection({ name: 'Xuxa' })
    const { d, searchByName } = deps([])
    await matchLinkedInProfile(d, { connectionId, companyId: u.companyId })
    expect(searchByName).toHaveBeenCalledWith({ firstName: 'Xuxa', lastName: '' })
  })
})

describe('attachConnectionAccount', () => {
  it('liga a conta, marca matched e limpa os candidatos', async () => {
    const { u, connectionId } = await pendingConnection({ status: 'needs_confirmation' })
    const accountId = await insertAccount(u, { platform: 'linkedin', handle: 'gabriel-dev' })
    await attachConnectionAccount(testSql(), { companyId: u.companyId, platform: 'linkedin', accountId })
    expect(await conn(connectionId)).toEqual({ account_id: accountId, profile_status: 'matched', profile_candidates: null })
  })
})
