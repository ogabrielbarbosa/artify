import { describe, expect, it } from 'vitest'
import { connectionsConfigured, envSchema, geminiOptions, imageGenerationEnabled } from '../src/env.js'

const base = {
  DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:55322/postgres',
  SUPABASE_URL: 'http://127.0.0.1:55321',
  SUPABASE_ANON_KEY: 'anon',
}
const keys = {
  APIFY_TOKEN: 't',
  GEMINI_API_KEY: 'k',
  GEMINI_MODEL_ANALYSIS: 'a',
  GEMINI_MODEL_EMBEDDING: 'e',
  SUPABASE_SERVICE_ROLE_KEY: 's',
}

describe('env', () => {
  it('ENABLE_WORKERS=false dispensa as chaves do Apify, do Gemini e a service role', () => {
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

  it('WEB_ORIGIN tem padrão http://localhost:3000 e aceita lista separada por vírgula', () => {
    expect(envSchema.parse({ ...base, ENABLE_WORKERS: 'false' }).WEB_ORIGIN).toEqual(['http://localhost:3000'])
    expect(
      envSchema.parse({ ...base, ENABLE_WORKERS: 'false', WEB_ORIGIN: 'https://app.exemplo.com' }).WEB_ORIGIN,
    ).toEqual(['https://app.exemplo.com'])
    expect(
      envSchema.parse({
        ...base,
        ENABLE_WORKERS: 'false',
        WEB_ORIGIN: ' https://app.exemplo.com, https://web-git-x.vercel.app ,',
      }).WEB_ORIGIN,
    ).toEqual(['https://app.exemplo.com', 'https://web-git-x.vercel.app'])
    expect(envSchema.safeParse({ ...base, ENABLE_WORKERS: 'false', WEB_ORIGIN: ' , ' }).success).toBe(false)
  })

  it('geminiOptions: com chave e modelo de embedding mesmo sem workers; sem um deles, undefined', () => {
    const off = { ...base, ENABLE_WORKERS: 'false' }
    expect(geminiOptions(envSchema.parse({ ...off, GEMINI_API_KEY: 'k', GEMINI_MODEL_EMBEDDING: 'e' }))).toEqual({
      apiKey: 'k',
      models: { analysis: '', embedding: 'e' },
    })
    expect(geminiOptions(envSchema.parse({ ...base, ...keys }))).toEqual({
      apiKey: 'k',
      models: { analysis: 'a', embedding: 'e' },
    })
    expect(geminiOptions(envSchema.parse({ ...off, GEMINI_API_KEY: 'k' }))).toBeUndefined()
    // Só o modelo de imagem não cria o client (a busca semântica dependeria do embedding); com os dois, `image` entra.
    expect(geminiOptions(envSchema.parse({ ...off, GEMINI_API_KEY: 'k', GEMINI_MODEL_IMAGE: 'i' }))).toBeUndefined()
    expect(geminiOptions(envSchema.parse({ ...off, GEMINI_API_KEY: 'k', GEMINI_MODEL_EMBEDDING: 'e', GEMINI_MODEL_IMAGE: 'i' }))).toEqual({
      apiKey: 'k',
      models: { analysis: '', embedding: 'e', image: 'i' },
    })
    expect(imageGenerationEnabled(envSchema.parse({ ...off, GEMINI_API_KEY: 'k', GEMINI_MODEL_IMAGE: 'i' }))).toBe(true)
    expect(imageGenerationEnabled(envSchema.parse({ ...off, GEMINI_API_KEY: 'k', GEMINI_MODEL_IMAGE: '' }))).toBe(false)
    // Como no .env.example: variáveis presentes, mas vazias.
    expect(geminiOptions(envSchema.parse({ ...off, GEMINI_API_KEY: '', GEMINI_MODEL_EMBEDDING: '' }))).toBeUndefined()
  })

  it('D: chave de cifra precisa de 32 bytes; rede configurada só com as três e a chave', () => {
    const off = { ...base, ENABLE_WORKERS: 'false' }
    const bad = envSchema.safeParse({ ...off, CONNECTION_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64') })
    expect(bad.success).toBe(false)
    expect(bad.error!.issues[0]!.message).toMatch(/32 bytes/)
    const key = Buffer.alloc(32, 1).toString('base64')
    const meta = { META_APP_ID: 'a', META_APP_SECRET: 's', META_REDIRECT_URI: 'https://api.test/v1/connections/instagram/callback' }
    expect(connectionsConfigured(envSchema.parse(off))).toEqual({ instagram: false, linkedin: false })
    expect(connectionsConfigured(envSchema.parse({ ...off, ...meta }))).toEqual({ instagram: false, linkedin: false })
    expect(connectionsConfigured(envSchema.parse({ ...off, ...meta, CONNECTION_ENCRYPTION_KEY: key }))).toEqual({
      instagram: true,
      linkedin: false,
    })
  })

  it('WEB_PUBLIC_URL (H) cai em http://localhost:3100 e perde a barra do fim', () => {
    expect(envSchema.parse({ ...base, ENABLE_WORKERS: 'false' }).WEB_PUBLIC_URL).toBe('http://localhost:3100')
    expect(envSchema.parse({ ...base, ENABLE_WORKERS: 'false', WEB_PUBLIC_URL: 'https://app.exemplo.dev/' }).WEB_PUBLIC_URL).toBe('https://app.exemplo.dev')
  })

  it('EXTENSION_ORIGINS: lista separada por vírgula; ausente é vazia', () => {
    expect(envSchema.parse({ ...base, ENABLE_WORKERS: 'false' }).EXTENSION_ORIGINS).toEqual([])
    expect(
      envSchema.parse({
        ...base,
        ENABLE_WORKERS: 'false',
        EXTENSION_ORIGINS: 'chrome-extension://abc, chrome-extension://def ,',
      }).EXTENSION_ORIGINS,
    ).toEqual(['chrome-extension://abc', 'chrome-extension://def'])
  })
})
