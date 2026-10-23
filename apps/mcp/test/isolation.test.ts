// Isolamento entre companies pelo MCP de verdade (SDK oficial, porta efêmera, tokens OAuth reais):
// o token de A nunca alcança dado de B, e o superadmin entra em company alheia deixando rastro.
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers, makePlatformAdmin } from '@repo/db/testing'
import { deleteOAuthClients, oauthToken, signUpUser, type TestUser } from './helpers/oauth.js'
import { seedCompany, type SeededCompany } from './helpers/seed.js'
import { listenMcp, mcpClient } from './helpers/servers.js'

let sql: Sql
let srv: Awaited<ReturnType<typeof listenMcp>>
let a: TestUser
let b: TestUser
let dataA: SeededCompany
let dataB: SeededCompany
let clientA: Client
let clientAdmin: Client
let adminId: string
const created: string[] = []

beforeAll(async () => {
  sql = createSql(databaseUrl)
  srv = await listenMcp(sql)
  a = await signUpUser('Estúdio A do Isolamento', created)
  b = await signUpUser('Estúdio B do Isolamento', created)
  dataA = await seedCompany(a.companyId, a.userId, `a${a.userId.slice(0, 6)}`)
  dataB = await seedCompany(b.companyId, b.userId, `b${b.userId.slice(0, 6)}`)
  clientA = await mcpClient(srv.url, (await oauthToken(a, 'Claude')).accessToken)
  const admin = await signUpUser('Consultoria do Isolamento', created)
  adminId = admin.userId
  await makePlatformAdmin(admin.userId)
  clientAdmin = await mcpClient(srv.url, (await oauthToken(admin, 'ChatGPT')).accessToken, 'openai-mcp')
})

afterAll(async () => {
  await clientA?.close()
  await clientAdmin?.close()
  await srv?.stop()
  await deleteOAuthClients()
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

type Result = { isError?: boolean; structuredContent?: unknown; _meta?: unknown; content: unknown }

/** Nada de B na resposta: nem id, nem @, nem o nome da company. */
function expectNoTraceOfB(res: Result) {
  const text = JSON.stringify([res.content, res.structuredContent, res._meta])
  for (const leak of [b.companyId, dataB.ownAccountId, dataB.rivalAccountId, dataB.cardId, dataB.jobId, ...dataB.postIds, dataB.ownHandle, 'Estúdio B']) {
    expect(text).not.toContain(leak)
  }
}

async function expectNotFound(name: string, args: Record<string, unknown>) {
  const res = (await clientA.callTool({ name, arguments: args })) as Result
  expect(res.isError, `${name} ${JSON.stringify(args)}`).toBe(true)
  expect(res._meta, `${name} ${JSON.stringify(args)}`).toMatchObject({ code: 'not_found' })
  expect(res.structuredContent).toBeUndefined()
  expectNoTraceOfB(res)
}

describe('apps/mcp — isolamento entre companies', () => {
  it('token de A em recurso de B → not_found em get_post, get_pipeline_card, get_job, remove_account', async () => {
    await expectNotFound('get_post', { post_id: dataB.postIds[0] })
    const [bPost] = await adminSql<{ url: string }[]>`select url from public.post where id = ${dataB.postIds[0]!}`
    await expectNotFound('get_post', { url: bPost!.url })
    await expectNotFound('get_pipeline_card', { card_id: dataB.cardId })

    const started = Date.now()
    await expectNotFound('get_job', { job_id: dataB.jobId, wait_seconds: 30 })
    expect(Date.now() - started).toBeLessThan(5_000) // alheio → not_found sem esperar

    await expectNotFound('remove_account', { account: dataB.ownAccountId })
    await expectNotFound('remove_account', { account: `@${dataB.ownHandle}` })
    await expectNotFound('remove_account', { account: dataB.rivalHandle.toUpperCase() })
    await expectNotFound('get_account_overview', { account: `@${dataB.rivalHandle}` })

    // Nada de B foi apagado nem alterado.
    const [left] = await adminSql<{ n: number }[]>`
      select count(*)::int as n from public.account where company_id = ${b.companyId}`
    expect(left!.n).toBe(2)
  })

  it('as listas de A só trazem A; pedir a company de B → forbidden (id) ou company_required só com as de A (nome)', async () => {
    for (const name of ['list_accounts', 'list_posts', 'list_pipeline', 'top_outliers']) {
      const res = (await clientA.callTool({ name, arguments: name === 'top_outliers' ? { min_tier: 'below_average' } : {} })) as Result
      expect(res.isError, name).toBeFalsy()
      expectNoTraceOfB(res)
    }
    const accounts = (await clientA.callTool({ name: 'list_accounts', arguments: {} })) as Result
    expect(JSON.stringify(accounts.structuredContent)).toContain(dataA.ownAccountId)

    // Pelo id: a company existe, mas não é de A → forbidden, sem nada de B.
    const byId = (await clientA.callTool({ name: 'get_workspace', arguments: { company: b.companyId } })) as Result
    expect(byId.isError).toBe(true)
    expect(byId._meta).toMatchObject({ code: 'forbidden' })
    expectNoTraceOfB(byId)
    // Pelo nome: não bate com nenhuma de A → company_required listando só as de A.
    const byName = (await clientA.callTool({
      name: 'get_workspace',
      arguments: { company: 'Estúdio B do Isolamento' },
    })) as Result
    expect(byName.isError).toBe(true)
    expect(byName._meta).toMatchObject({
      code: 'company_required',
      options: [{ id: a.companyId }],
    })
    // O texto pode repetir o nome que A digitou; o que não pode aparecer é o id de B.
    expect(JSON.stringify(byName)).not.toContain(b.companyId)
  })

  it('superadmin com company de outro cliente → ok e uma linha nova em admin_access_log', async () => {
    const count = async () => {
      const [r] = await adminSql<{ n: number }[]>`
        select count(*)::int as n from public.admin_access_log
        where admin_profile_id = ${adminId} and company_id = ${b.companyId}`
      return r!.n
    }
    const before = await count()
    const res = (await clientAdmin.callTool({ name: 'get_workspace', arguments: { company: b.companyId } })) as Result
    expect(res.isError).toBeFalsy()
    expect(res.structuredContent).toMatchObject({ company: { id: b.companyId, name: 'Estúdio B do Isolamento' } })
    expect(await count()).toBe(before + 1)

    const post = (await clientAdmin.callTool({
      name: 'get_post',
      arguments: { company: 'Estúdio B do Isolamento', post_id: dataB.postIds[0] },
    })) as Result
    expect(post.isError).toBeFalsy()
    expect(post.structuredContent).toMatchObject({ id: dataB.postIds[0] })
    expect(await count()).toBe(before + 2)
  })

  it('regenerate_voice_guide com o token de A cria job só em A e não muda a fonte do guia de B', async () => {
    await adminSql`insert into business_profile (company_id, voice_guide, voice_guide_source)
      values (${b.companyId}, 'guia de b', 'manual') on conflict (company_id) do update set voice_guide_source = 'manual'`
    const res = (await clientA.callTool({ name: 'regenerate_voice_guide', arguments: {} })) as Result
    expect(res.isError).toBeFalsy()
    expectNoTraceOfB(res)
    const jobId = (res.structuredContent as { job_id: string }).job_id
    const [job] = await adminSql`select company_id, kind, origin from public.job where id = ${jobId}`
    expect(job).toMatchObject({ company_id: a.companyId, kind: 'voice_guide', origin: 'mcp' })
    const [bp] = await adminSql`select voice_guide_source from business_profile where company_id = ${b.companyId}`
    expect(bp!.voice_guide_source).toBe('manual')
  })
})

