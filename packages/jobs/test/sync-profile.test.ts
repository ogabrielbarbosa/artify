import { afterAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { syncProfile } from '../src/handlers/sync-profile.js'
import { endTestSql, fakeDeps, fakeInstagram } from './fakes.js'
import { created, getAccount, getJob, insertAccount, newCompany, newJob } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

describe('syncProfile', () => {
  it('ok → job succeeded com total null, sem buscar posts', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const jobId = await newJob(u, accountId, 'sync_profile')
    const deps = fakeDeps()
    await syncProfile(deps, { accountId, companyId: u.companyId, jobId })
    expect(await getJob(jobId)).toMatchObject({ status: 'succeeded', total: null, progress: 0 })
    expect(deps.instagram.calls.fetchProfile).toEqual(['ogabarbosa'])
    expect(deps.instagram.calls.fetchPosts).toEqual([])
  })

  it('perfil que sumiu → account not_found e job failed not_found', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u, { kind: 'rival', handle: 'sp_sumiu' })
    const jobId = await newJob(u, accountId, 'sync_profile')
    const deps = fakeDeps({ instagram: fakeInstagram({ profile: null }) })
    await syncProfile(deps, { accountId, companyId: u.companyId, jobId })
    expect((await getAccount(accountId)).status).toBe('not_found')
    expect(await getJob(jobId)).toMatchObject({ status: 'failed', error: 'not_found' })
    expect(deps.instagram.calls.fetchPosts).toEqual([])
  })
})
