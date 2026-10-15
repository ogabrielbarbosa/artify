import { describe, expect, it } from 'vitest'
import { envSchema } from '../src/env.js'

const base = {
  DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:55322/postgres',
  SUPABASE_URL: 'http://127.0.0.1:55321',
  SUPABASE_ANON_KEY: 'anon',
}
const keys = { APIFY_TOKEN: 't', GEMINI_API_KEY: 'k', GEMINI_MODEL_ANALYSIS: 'a', GEMINI_MODEL_EMBEDDING: 'e' }

describe('env', () => {
  it('ENABLE_WORKERS=false dispensa as chaves do Apify e do Gemini', () => {
    expect(envSchema.parse({ ...base, ENABLE_WORKERS: 'false' }).ENABLE_WORKERS).toBe(false)
  })

  it('ENABLE_WORKERS é true por padrão e aí as chaves são obrigatórias', () => {
    const r = envSchema.safeParse(base)
    expect(r.success).toBe(false)
    expect(r.error!.issues.map((i) => i.path[0]).sort()).toEqual(Object.keys(keys).sort())
    expect(envSchema.parse({ ...base, ...keys }).ENABLE_WORKERS).toBe(true)
  })

  it('pools e limite de download têm padrão e aceitam override do env', () => {
    const env = envSchema.parse({ ...base, ENABLE_WORKERS: 'false' })
    expect(env).toMatchObject({ DB_POOL_MAX: 5, BOSS_POOL_MAX: 4, DOWNLOAD_MAX_BYTES: 200 * 1024 * 1024 })
    const custom = envSchema.parse({
      ...base,
      ENABLE_WORKERS: 'false',
      DB_POOL_MAX: '8',
      BOSS_POOL_MAX: '2',
      DOWNLOAD_MAX_BYTES: '1048576',
    })
    expect(custom).toMatchObject({ DB_POOL_MAX: 8, BOSS_POOL_MAX: 2, DOWNLOAD_MAX_BYTES: 1048576 })
    expect(envSchema.safeParse({ ...base, ENABLE_WORKERS: 'false', DB_POOL_MAX: '0' }).success).toBe(false)
  })
})
