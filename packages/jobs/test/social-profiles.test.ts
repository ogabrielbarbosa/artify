import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { schema } from '@repo/db'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import type { Profile } from '@repo/integrations'
import { refreshProfile } from '../src/handlers/profile.js'
import { endTestSql, FIXED_NOW, fakeDeps, fakeInstagram, fixtureProfile } from './fakes.js'
import { created, db, getAccount, insertAccount, newCompany } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

const uid = () => randomUUID().slice(0, 8)

const SOURCE_ID = 'synthetic_catalogo'

function profile(over: Partial<Profile> = {}): Profile {
  return {
    ...fixtureProfile(),
    displayName: 'Pessoa Catalogada',
    followers: 1234,
    avatarUrl: `https://scontent.cdninstagram.com/v/t51.2885-19/${SOURCE_ID}.jpg?sig=1`,
    avatarSourceId: SOURCE_ID,
    ...over,
  }
}

async function socialProfileById(id: string) {
  const [row] = await db().select().from(schema.socialProfile).where(eq(schema.socialProfile.id, id))
  return row
}

async function socialProfileByExternal(externalId: string) {
  return db()
    .select()
    .from(schema.socialProfile)
    .where(and(eq(schema.socialProfile.platform, 'instagram'), eq(schema.socialProfile.externalId, externalId)))
}

async function accountsOn(socialProfileId: string) {
  return db()
    .select({ id: schema.account.id })
    .from(schema.account)
    .where(eq(schema.account.socialProfileId, socialProfileId))
}

async function refresh(u: { companyId: string }, accountId: string, p: Profile) {
  const deps = fakeDeps({ instagram: fakeInstagram({ profile: p }) })
  return refreshProfile(deps, { companyId: u.companyId, accountId })
}

describe('catálogo de perfis no refreshProfile', () => {
  it('refreshProfile grava external_id, display_name, avatar_path, followers e last_seen_at no social_profile da conta', async () => {
    const id = uid()
    const u = await newCompany()
    const accountId = await insertAccount(u, { handle: `cat_${id}` })
    const linked = (await getAccount(accountId)).socialProfileId!

    expect(await refresh(u, accountId, profile({ externalId: `EX_${id}` }))).toBe('ok')

    const acc = await getAccount(accountId)
    expect(acc.socialProfileId).toBe(linked)
    expect(await socialProfileById(linked)).toMatchObject({
      platform: 'instagram',
      handle: `cat_${id}`,
      externalId: `EX_${id}`,
      displayName: 'Pessoa Catalogada',
      avatarPath: `${u.companyId}/${accountId}/${SOURCE_ID}.jpg`,
      followers: 1234,
      lastSeenAt: FIXED_NOW,
    })
  })

  it('troca de @: external_id já catalogado com o @ antigo', async () => {
    const id = uid()
    const e1 = `E1_${id}`
    const x = await newCompany()
    const oldAccount = await insertAccount(x, { handle: `velho_${id}`, kind: 'rival' })
    const e1Row = (await getAccount(oldAccount)).socialProfileId!
    await db().update(schema.socialProfile).set({ externalId: e1 }).where(eq(schema.socialProfile.id, e1Row))

    const y = await newCompany()
    const newAccount = await insertAccount(y, { handle: `novo_${id}`, kind: 'rival' })
    const triggerRow = (await getAccount(newAccount)).socialProfileId!
    expect(triggerRow).not.toBe(e1Row)

    expect(await refresh(y, newAccount, profile({ externalId: e1 }))).toBe('ok')

    expect((await getAccount(newAccount)).socialProfileId).toBe(e1Row)
    expect((await getAccount(oldAccount)).socialProfileId).toBe(e1Row)
    expect(await socialProfileById(e1Row)).toMatchObject({ handle: `novo_${id}`, externalId: e1 })
    expect(await socialProfileById(triggerRow)).toMatchObject({
      handle: `novo_${id}#${triggerRow}`,
      externalId: null,
    })
    expect(await accountsOn(triggerRow)).toHaveLength(0)
  })

  it('@ reaproveitado por outra pessoa', async () => {
    const id = uid()
    const e2 = `E2_${id}`
    const e3 = `E3_${id}`
    const x = await newCompany()
    const oldAccount = await insertAccount(x, { handle: `reuso_${id}`, kind: 'rival' })
    const e2Row = (await getAccount(oldAccount)).socialProfileId!
    await db().update(schema.socialProfile).set({ externalId: e2 }).where(eq(schema.socialProfile.id, e2Row))

    const y = await newCompany()
    const newAccount = await insertAccount(y, { handle: `reuso_${id}`, kind: 'rival' })
    expect((await getAccount(newAccount)).socialProfileId).toBe(e2Row)

    expect(await refresh(y, newAccount, profile({ externalId: e3 }))).toBe('ok')

    const [e3Row] = await socialProfileByExternal(e3)
    expect(e3Row).toMatchObject({ handle: `reuso_${id}`, externalId: e3 })
    expect((await getAccount(newAccount)).socialProfileId).toBe(e3Row!.id)
    expect(await socialProfileById(e2Row)).toMatchObject({ handle: `reuso_${id}#${e2Row}`, externalId: e2 })
    expect((await getAccount(oldAccount)).socialProfileId).toBe(e2Row)
  })

  it('refresh repetido é idempotente', async () => {
    const id = uid()
    const ex = `EI_${id}`
    const u = await newCompany()
    const accountId = await insertAccount(u, { handle: `idem_${id}` })

    await refresh(u, accountId, profile({ externalId: ex }))
    const first = await getAccount(accountId)
    await refresh(u, accountId, profile({ externalId: ex }))
    const second = await getAccount(accountId)

    expect(second.socialProfileId).toBe(first.socialProfileId)
    expect(await socialProfileByExternal(ex)).toHaveLength(1)
    const handles = await db()
      .select({ id: schema.socialProfile.id })
      .from(schema.socialProfile)
      .where(eq(schema.socialProfile.handle, `idem_${id}`))
    expect(handles).toHaveLength(1)
  })

  it('not_found não mexe no catálogo', async () => {
    const id = uid()
    const u = await newCompany()
    const accountId = await insertAccount(u, { handle: `nf_${id}` })
    const linked = (await getAccount(accountId)).socialProfileId!
    const before = await socialProfileById(linked)

    const deps = fakeDeps({ instagram: fakeInstagram({ profile: null }) })
    expect(await refreshProfile(deps, { companyId: u.companyId, accountId })).toBe('not_found')

    expect(await socialProfileById(linked)).toEqual(before)
    expect((await getAccount(accountId)).socialProfileId).toBe(linked)
  })
})
