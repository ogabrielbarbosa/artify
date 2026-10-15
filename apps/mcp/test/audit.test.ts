import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { createJobsPort } from '@repo/jobs'
import { createMcpApp } from '../src/app.js'
import { recordToolCall } from '../src/audit.js'
import { grantsClientName } from '../src/auth.js'
import { deleteOAuthClients, oauthToken, signUpUser, SUPABASE_ANON_KEY, SUPABASE_URL, supabaseClient, type TestUser } from './helpers/oauth.js'

const PUBLIC_URL = 'http://localhost:8788'

let sql: Sql
let app: ReturnType<typeof createMcpApp>
let user: TestUser
let token: { accessToken: string; clientId: string }
const created: string[] = []

beforeAll(async () => {
  sql = createSql(databaseUrl)
  app = createMcpApp({
    sql,
    supabase: supabaseClient(),
    jobs: createJobsPort({ sql, enqueue: async () => {} }),
    publicUrl: PUBLIC_URL,
    supabaseUrl: SUPABASE_URL,
    clientName: grantsClientName(SUPABASE_URL, SUPABASE_ANON_KEY),
  })
  user = await signUpUser('Estúdio da Auditoria', created)
  token = await oauthToken(user, 'Claude')
})

afterAll(async () => {
  await deleteOAuthClients()
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

const inMemoryFetch: typeof fetch = async (input, init) => {
  const req = new Request(input instanceof Request ? input : String(input), init)
  req.headers.set('host', new URL(req.url).host)
  return app.request(req)
}

async function connect() {
  const client = new Client({ name: 'teste-auditoria', version: '0.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${PUBLIC_URL}/mcp`), {
      fetch: inMemoryFetch,
      requestInit: { headers: { authorization: `Bearer ${token.accessToken}` } },
    }),
  )
  return client
}

const rows = () =>
  adminSql<Record<string, unknown>[]>`select * from mcp_audit_log where profile_id = ${user.userId} order by created_at`

describe('auditoria das tools', () => {
  it('tools/call grava auditoria com tool, company, duração e error_code, sem argumentos', async () => {
    const client = await connect()
    await client.callTool({ name: 'get_workspace', arguments: {} })
    const [ok] = await rows()
    expect(ok).toMatchObject({
      company_id: user.companyId,
      profile_id: user.userId,
      client_id: token.clientId,
      client_name: 'Claude',
      tool: 'get_workspace',
      error_code: null,
    })
    expect(typeof ok!.duration_ms).toBe('number')
    expect(Object.keys(ok!).sort()).toEqual(
      ['client_id', 'client_name', 'company_id', 'created_at', 'duration_ms', 'error_code', 'id', 'profile_id', 'tool'].sort(),
    )

    // erro (company inexistente) também é auditado, com o código e a company do usuário
    await client.callTool({ name: 'get_workspace', arguments: { company: 'não existe' } })
    const all = await rows()
    expect(all).toHaveLength(2)
    expect(all[1]).toMatchObject({ company_id: user.companyId, tool: 'get_workspace', error_code: 'company_required' })
    await client.close()
  })

  it('falha na gravação só loga: a tool responde normalmente', async () => {
    const closed = createSql(databaseUrl)
    await closed.end()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(
      recordToolCall(closed, {
        userId: user.userId,
        companyId: user.companyId,
        clientId: 'x',
        clientName: null,
        tool: 'get_workspace',
        durationMs: 1,
        errorCode: null,
      }),
    ).resolves.toBeUndefined()
    expect(log).toHaveBeenCalledOnce()
    log.mockRestore()
  })

  it('sem company resolvida e sem nenhuma company do usuário, não grava (e não falha)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const before = (await rows()).length
    await expect(
      recordToolCall(sql, {
        userId: '00000000-0000-0000-0000-000000000000',
        companyId: null,
        clientId: 'x',
        clientName: null,
        tool: 'get_workspace',
        durationMs: 1,
        errorCode: 'forbidden',
      }),
    ).resolves.toBeUndefined()
    expect((await rows()).length).toBe(before)
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})
