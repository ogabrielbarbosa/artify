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

import { assertLocalDatabase } from '../../e2e/local-db'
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
