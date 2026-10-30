import { describe, expect, it } from 'vitest'
import { allowedHosts } from '../src/app.js'
import { envSchema, sqlOptions } from '../src/env.js'

const base = {
  DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:55322/postgres',
  SUPABASE_URL: 'http://127.0.0.1:55321',
  SUPABASE_ANON_KEY: 'anon',
}

describe('env do MCP', () => {
  it('fora de produção, MCP_PUBLIC_URL cai em http://localhost:8788', () => {
    expect(envSchema.parse(base).MCP_PUBLIC_URL).toBe('http://localhost:8788')
    expect(envSchema.parse({ ...base, NODE_ENV: 'development' }).MCP_PUBLIC_URL).toBe('http://localhost:8788')
  })

  it('em produção, WEB_PUBLIC_URL é obrigatório (H: senão o editor_url do MCP aponta para localhost)', () => {
    const r = envSchema.safeParse({ ...base, NODE_ENV: 'production', MCP_PUBLIC_URL: 'https://mcp.exemplo.dev' })
    expect(r.success).toBe(false)
    expect(r.error!.issues.map((i) => i.path[0])).toEqual(['WEB_PUBLIC_URL'])
    const ok = envSchema.parse({ ...base, NODE_ENV: 'production', MCP_PUBLIC_URL: 'https://mcp.exemplo.dev', WEB_PUBLIC_URL: 'https://app.exemplo.dev/' })
    expect(ok.WEB_PUBLIC_URL).toBe('https://app.exemplo.dev')
  })

  it('em produção, MCP_PUBLIC_URL é obrigatório', () => {
    const r = envSchema.safeParse({ ...base, NODE_ENV: 'production', WEB_PUBLIC_URL: 'https://app.exemplo.dev' })
    expect(r.success).toBe(false)
    expect(r.error!.issues.map((i) => i.path[0])).toEqual(['MCP_PUBLIC_URL'])
    const ok = envSchema.parse({ ...base, NODE_ENV: 'production', MCP_PUBLIC_URL: 'https://mcp.exemplo.dev/', WEB_PUBLIC_URL: 'https://app.exemplo.dev' })
    expect(ok.MCP_PUBLIC_URL).toBe('https://mcp.exemplo.dev')
  })

  it('MCP_ALLOWED_HOSTS é lista opcional separada por vírgula', () => {
    expect(envSchema.parse(base).MCP_ALLOWED_HOSTS).toEqual([])
    expect(envSchema.parse({ ...base, MCP_ALLOWED_HOSTS: ' Mcp.Exemplo.dev , outro.dev:8443,,' }).MCP_ALLOWED_HOSTS).toEqual([
      'mcp.exemplo.dev',
      'outro.dev:8443',
    ])
  })

  it('allowedHosts junta o host público, localhost na porta local e os extras', () => {
    expect(allowedHosts('https://mcp.exemplo.dev', 8080, ['alias.exemplo.dev'])).toEqual([
      'mcp.exemplo.dev',
      'localhost:8080',
      '127.0.0.1:8080',
      'alias.exemplo.dev',
    ])
    expect(allowedHosts('http://localhost:8788')).toEqual(['localhost:8788', '127.0.0.1:8788'])
  })

  it('WEB_PUBLIC_URL (H) cai em http://localhost:3100 e perde a barra do fim', () => {
    expect(envSchema.parse(base).WEB_PUBLIC_URL).toBe('http://localhost:3100')
    expect(envSchema.parse({ ...base, WEB_PUBLIC_URL: 'https://app.exemplo.dev/' }).WEB_PUBLIC_URL).toBe('https://app.exemplo.dev')
  })

  it('no transaction pooler (porta 6543) o postgres.js vai sem prepared statements; no session (5432), com', () => {
    const tx = 'postgresql://postgres.ref:x@aws-1-sa-east-1.pooler.supabase.com:6543/postgres'
    const session = 'postgresql://postgres.ref:x@aws-1-sa-east-1.pooler.supabase.com:5432/postgres'
    expect(sqlOptions(tx, 1)).toEqual({ max: 1, prepare: false })
    expect(sqlOptions(session, 1)).toEqual({ max: 1 })
  })
})
