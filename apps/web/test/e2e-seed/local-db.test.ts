import { describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({ used: false }))
vi.mock('@repo/db/testing', () => ({
  databaseUrl: 'postgresql://postgres.abc:senha@aws-0-sa-east-1.pooler.supabase.com:5432/postgres',
  adminSql: () => {
    db.used = true
    return Promise.resolve([])
  },
  deleteTestUsers: async () => {
    db.used = true
  },
  makePlatformAdmin: async () => {
    db.used = true
  },
}))

import { assertLocalDatabase, assertLocalE2eEnv, assertLocalSupabase } from '../../e2e/local-db'
import { purgeSeed, seed } from '../../e2e/seed'

describe('seed só roda no banco local', () => {
  it('aceita 127.0.0.1, localhost e ::1', () => {
    for (const url of [
      'postgresql://postgres:postgres@127.0.0.1:55322/postgres',
      'postgres://postgres:postgres@localhost:55322/postgres',
      'postgresql://postgres:postgres@[::1]:55322/postgres',
    ]) {
      expect(() => assertLocalDatabase(url)).not.toThrow()
    }
  })

  it('recusa qualquer outro host (ou URL inválida) com erro claro', () => {
    for (const url of [
      'postgresql://postgres:x@db.nvswhfklyjhkyplpzlop.supabase.co:5432/postgres',
      'postgresql://postgres:x@127.0.0.1.evil.example:5432/postgres',
      'não é url',
    ]) {
      expect(() => assertLocalDatabase(url)).toThrow(/DATABASE_URL.*local/)
    }
  })

  it('seed e purge param antes de tocar no banco remoto', async () => {
    await expect(purgeSeed('dev')).rejects.toThrow(/DATABASE_URL.*local/)
    await expect(seed({ prefix: 'dev', supabaseUrl: 'http://127.0.0.1:55321', anonKey: 'k' })).rejects.toThrow(
      /DATABASE_URL.*local/,
    )
    expect(db.used).toBe(false)
  })
})

describe('E2E só roda contra o Supabase local', () => {
  const local = { DATABASE_URL: 'postgresql://postgres:x@127.0.0.1:55322/postgres', SUPABASE_URL: 'http://127.0.0.1:55321' }

  it('assertLocalSupabase aceita local e recusa a nuvem com erro claro', () => {
    expect(() => assertLocalSupabase('http://127.0.0.1:55321')).not.toThrow()
    expect(() => assertLocalSupabase('http://localhost:55321')).not.toThrow()
    expect(() => assertLocalSupabase('https://nvswhfklyjhkyplpzlop.supabase.co')).toThrow(/SUPABASE_URL.*local/)
    expect(() => assertLocalSupabase('lixo')).toThrow(/URL inválida/)
  })

  it('assertLocalE2eEnv confere banco, SUPABASE_URL e NEXT_PUBLIC_SUPABASE_URL', () => {
    expect(() => assertLocalE2eEnv(local)).not.toThrow()
    expect(() => assertLocalE2eEnv({ ...local, SUPABASE_URL: 'https://x.supabase.co' })).toThrow(/SUPABASE_URL/)
    expect(() => assertLocalE2eEnv({ ...local, NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co' })).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL/,
    )
    expect(() => assertLocalE2eEnv({ ...local, DATABASE_URL: 'postgresql://p:x@aws.pooler.supabase.com:5432/postgres' })).toThrow(
      /DATABASE_URL/,
    )
    expect(() => assertLocalE2eEnv({ SUPABASE_URL: local.SUPABASE_URL })).toThrow(/DATABASE_URL/)
  })

  it('seed recusa SUPABASE_URL remoto antes de cadastrar (mesmo com banco local)', async () => {
    vi.resetModules()
    vi.doMock('@repo/db/testing', () => ({
      databaseUrl: 'postgresql://postgres:x@127.0.0.1:55322/postgres',
      adminSql: () => Promise.resolve([]),
      deleteTestUsers: async () => {},
      makePlatformAdmin: async () => {},
    }))
    const { seed: seedLocalDb } = await import('../../e2e/seed')
    await expect(
      seedLocalDb({ prefix: 'dev', supabaseUrl: 'https://nvswhfklyjhkyplpzlop.supabase.co', anonKey: 'k' }),
    ).rejects.toThrow(/SUPABASE_URL.*local/)
  })
})
