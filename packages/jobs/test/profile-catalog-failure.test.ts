import { eq } from 'drizzle-orm'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { schema } from '@repo/db'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { refreshProfile } from '../src/handlers/profile.js'
import { catalogProfile } from '../src/store/social-profiles.js'
import { endTestSql, FIXED_NOW, fakeDeps, fakeInstagram, fixtureProfile } from './fakes.js'
import { created, db, getAccount, insertAccount, newCompany } from './helpers.js'

// O catálogo é um efeito colateral da coleta: falhar nele não pode derrubar a sincronização.
vi.mock('../src/store/social-profiles.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/store/social-profiles.js')>()
  return { ...real, catalogProfile: vi.fn(real.catalogProfile) }
})
const catalog = vi.mocked(catalogProfile)

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

afterEach(() => {
  vi.restoreAllMocks()
  catalog.mockClear()
})

const pgError = (code: string) => Object.assign(new Error(`pg ${code}`), { code })

async function scenario() {
  const u = await newCompany()
  const accountId = await insertAccount(u, { kind: 'rival', handle: `cat${Date.now()}` })
  return { ...u, accountId }
}

const snapshotsOf = (accountId: string) =>
  db().select().from(schema.accountSnapshot).where(eq(schema.accountSnapshot.accountId, accountId))

describe('refreshProfile com falha no catálogo', () => {
  it('erro qualquer: loga, devolve ok e a conta e o snapshot ficam gravados', async () => {
    const s = await scenario()
    catalog.mockRejectedValueOnce(new Error('catálogo fora'))
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const deps = fakeDeps({ instagram: fakeInstagram({ profile: fixtureProfile() }) })

    expect(await refreshProfile(deps, { companyId: s.companyId, accountId: s.accountId })).toBe('ok')

    expect(catalog).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalled()
    expect(await snapshotsOf(s.accountId)).toHaveLength(1)
    expect((await getAccount(s.accountId)).lastSyncedAt).toEqual(FIXED_NOW)
  })

  it.each(['23505', '40P01'])('erro %s tenta de novo uma vez e segue', async (code) => {
    const s = await scenario()
    catalog.mockRejectedValueOnce(pgError(code))
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const deps = fakeDeps({ instagram: fakeInstagram({ profile: fixtureProfile() }) })

    expect(await refreshProfile(deps, { companyId: s.companyId, accountId: s.accountId })).toBe('ok')

    expect(catalog).toHaveBeenCalledTimes(2)
    expect(spy).not.toHaveBeenCalled()
    expect((await getAccount(s.accountId)).socialProfileId).not.toBeNull()
  })

  it('conflito que persiste na segunda tentativa: loga e devolve ok', async () => {
    const s = await scenario()
    catalog.mockRejectedValueOnce(pgError('23505')).mockRejectedValueOnce(pgError('23505'))
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const deps = fakeDeps({ instagram: fakeInstagram({ profile: fixtureProfile() }) })

    expect(await refreshProfile(deps, { companyId: s.companyId, accountId: s.accountId })).toBe('ok')
    expect(catalog).toHaveBeenCalledTimes(2)
    expect(spy).toHaveBeenCalled()
    expect(await snapshotsOf(s.accountId)).toHaveLength(1)
  })
})
