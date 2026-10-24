import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers, makePlatformAdmin, creatorFor } from '@repo/db/testing'
import { ActionError, type ActionDeps, type JobsPort } from '../../src/index.js'
import { card } from '../results-fixtures.js'
import { clientLabel, getWorkspace, resolveToolCompany, summarizeWorkspace, runTool, TOOLS, type ToolContext } from '../../src/mcp/index.js'

type U = { userId: string; companyId: string }

let sql: Sql
let deps: ActionDeps
const created: string[] = []
const extraCompanies: string[] = []

// get_workspace não enfileira: um port que falha se for chamado.
const noJobs = new Proxy({} as JobsPort, {
  get: () => () => Promise.reject(new Error('get_workspace não enfileira')),
})

beforeAll(() => {
  sql = createSql(databaseUrl)
  deps = { sql, jobs: noJobs }
})

afterAll(async () => {
  if (extraCompanies.length) await adminSql`delete from public.company where id in ${adminSql(extraCompanies)}`
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

async function user(companyName: string): Promise<U> {
  const u = await createTestUser({ companyName })
  created.push(u.userId)
  return u
}

/** Segunda company do mesmo usuário (membro de várias). */
async function addCompany(u: U, name: string): Promise<string> {
  const [c] = await adminSql<{ id: string }[]>`insert into public.company (name) values (${name}) returning id`
  await adminSql`insert into public.company_user (company_id, profile_id, role) values (${c!.id}, ${u.userId}, 'owner')`
  extraCompanies.push(c!.id)
  return c!.id
}

async function addAccount(companyId: string, kind: 'own' | 'rival' | 'reference', handle: string, status = 'active') {
  const [row] = await adminSql<{ id: string }[]>`
    insert into public.account (company_id, creator_id, kind, handle, status, origin)
    values (${companyId}, ${await creatorFor(companyId, kind)}, ${kind}, ${handle}, ${status}, 'web') returning id
  `
  return row!.id
}

const tc = (u: U, over: Partial<ToolContext> = {}): ToolContext => ({
  deps,
  userId: u.userId,
  isPlatformAdmin: false,
  clientName: 'Claude',
  clientId: randomUUID(),
  ...over,
})

async function companyError(p: Promise<unknown>) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  )
  expect(err).toBeInstanceOf(ActionError)
  return err as ActionError
}

const getWorkspaceDef = TOOLS.find((t) => t.name === 'get_workspace')!

describe('resolveToolCompany', () => {
  it('uma company → ok, sem parâmetro, origem mcp', async () => {
    const u = await user('Única Company')
    const ctx = await resolveToolCompany(sql, {
      userId: u.userId,
      isPlatformAdmin: false,
      action: 'mcp get_workspace',
      originDetail: 'ChatGPT',
    })
    expect(ctx).toMatchObject({ companyId: u.companyId, origin: 'mcp', originDetail: 'ChatGPT', actingAsAdmin: false })
  })

  it('várias companies sem company → company_required com as opções', async () => {
    const u = await user('Primeira Várias')
    const second = await addCompany(u, 'Segunda Várias')
    const err = await companyError(
      resolveToolCompany(sql, { userId: u.userId, isPlatformAdmin: false, action: 'x', originDetail: null }),
    )
    expect(err.code).toBe('company_required')
    const ids = (err.data?.options as { id: string }[]).map((o) => o.id).sort()
    expect(ids).toEqual([u.companyId, second].sort())
  })

  it('por id, por nome (sem acento, qualquer caixa) e por @ da conta própria → ok', async () => {
    const u = await user('Clínica Sorriso')
    const other = await addCompany(u, 'Padaria Pão')
    const handle = `own${randomUUID().slice(0, 8)}`
    await addAccount(other, 'own', handle)
    const base = { userId: u.userId, isPlatformAdmin: false, action: 'x', originDetail: null }

    expect((await resolveToolCompany(sql, { ...base, company: other })).companyId).toBe(other)
    expect((await resolveToolCompany(sql, { ...base, company: 'clinica sorriso' })).companyId).toBe(u.companyId)
    expect((await resolveToolCompany(sql, { ...base, company: `@${handle.toUpperCase()}` })).companyId).toBe(other)
    expect((await resolveToolCompany(sql, { ...base, company: handle })).companyId).toBe(other)
  })

  it('nome ambíguo → company_required com as opções que bateram', async () => {
    const u = await user('Estúdio Duplo')
    const twin = await addCompany(u, 'estudio duplo')
    await addCompany(u, 'Outra Coisa')
    const err = await companyError(
      resolveToolCompany(sql, { userId: u.userId, isPlatformAdmin: false, action: 'x', originDetail: null, company: 'Estudio Duplo' }),
    )
    expect(err.code).toBe('company_required')
    const options = err.data?.options as { id: string; name: string }[]
    expect(options.map((o) => o.id).sort()).toEqual([u.companyId, twin].sort())
  })

  it('company de outro usuário (id ou nome) → nunca entra', async () => {
    const a = await user('Company de A')
    const b = await user('Company Secreta de B')
    const base = { userId: a.userId, isPlatformAdmin: false, action: 'x', originDetail: null }
    expect((await companyError(resolveToolCompany(sql, { ...base, company: b.companyId }))).code).toBe('forbidden')
    expect((await companyError(resolveToolCompany(sql, { ...base, company: 'Company Secreta de B' }))).code).toBe(
      'company_required',
    )
  })

  it('superadmin entra em company alheia por nome e grava admin_access_log', async () => {
    const admin = await user('Company do Admin')
    await makePlatformAdmin(admin.userId)
    const name = `Cliente ${randomUUID().slice(0, 8)}`
    const client = await user(name)
    const ctx = await resolveToolCompany(sql, {
      userId: admin.userId,
      isPlatformAdmin: true,
      action: 'mcp get_workspace',
      originDetail: 'Claude',
      company: name,
    })
    expect(ctx).toMatchObject({ companyId: client.companyId, actingAsAdmin: true })
    const logs = await adminSql`
      select action from public.admin_access_log where admin_profile_id = ${admin.userId} and company_id = ${client.companyId}
    `
    expect(logs.map((l) => l.action)).toContain('mcp get_workspace')
  })
})

describe('clientLabel', () => {
  it('normaliza o nome do cliente', () => {
    expect(clientLabel('openai-mcp', 'cid')).toBe('ChatGPT')
    expect(clientLabel('ChatGPT Developer Mode', 'cid')).toBe('ChatGPT')
    expect(clientLabel('claude-ai', 'cid')).toBe('Claude')
    expect(clientLabel('Cursor', 'cid')).toBe('Cursor')
    expect(clientLabel('  ', 'cid')).toBe('cid')
    expect(clientLabel(null, 'cid')).toBe('cid')
  })
})

describe('get_workspace', () => {
  it('devolve company, contas, jobs em andamento e contagem da pipeline', async () => {
    const u = await user('Workspace Completo')
    await adminSql`update public.company set niche = 'marketing para dentistas' where id = ${u.companyId}`
    const own = await addAccount(u.companyId, 'own', 'minhaconta')
    await adminSql`
      insert into public.account_snapshot (company_id, account_id, captured_at, followers)
      values (${u.companyId}, ${own}, now() - interval '2 days', 1000), (${u.companyId}, ${own}, now(), 1234)
    `
    const rival = await addAccount(u.companyId, 'rival', 'rival1', 'not_found')
    await addAccount(u.companyId, 'reference', 'referencia1')
    await adminSql`
      insert into public.job (company_id, kind, status, progress, total, account_id, origin)
      values (${u.companyId}, 'sync_account', 'running', 3, 10, ${rival}, 'web'),
             (${u.companyId}, 'sync_reddit', 'succeeded', 1, 1, null, 'web')
    `
    await adminSql`
      insert into public.pipeline_card (company_id, title, status, origin)
      values (${u.companyId}, 'a', 'idea', 'web'), (${u.companyId}, 'b', 'idea', 'web'), (${u.companyId}, 'c', 'script', 'web')
    `

    const res = await runTool(getWorkspaceDef, {}, tc(u))
    expect(res.isError).toBeUndefined()
    expect(res.companyId).toBe(u.companyId)
    expect(res.errorCode).toBeNull()
    const data = res.structuredContent as Record<string, any>
    expect(data.company).toEqual({ id: u.companyId, name: 'Workspace Completo', niche: 'marketing para dentistas' })
    expect(data.platforms).toEqual(['instagram'])
    expect(data.me.profiles).toEqual([
      expect.objectContaining({ platform: 'instagram', handle: 'minhaconta', followers: 1234, followers_null_reason: null, status: 'active' }),
    ])
    expect(data.rivals).toEqual([
      expect.objectContaining({ accounts: [{ id: rival, platform: 'instagram', handle: 'rival1', status: 'not_found' }] }),
    ])
    expect(data.references).toHaveLength(1)
    expect(data.subreddits).toBeUndefined()
    expect(data.jobs_in_progress).toEqual([
      expect.objectContaining({ kind: 'sync_account', status: 'running', progress: 3, total: 10, account_handle: 'rival1' }),
    ])
    expect(data.jobs_in_progress[0].created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/)
    expect(data.pipeline).toEqual({ idea: 2, script: 1, ready: 0, published: 0 })

    const text = res.content[0].text
    expect(text).toContain('Workspace Completo')
    expect(text).toContain('@minhaconta')
    expect(text).toContain('Perfis de inspiração acompanhados (1):')
    expect(text).toContain('Perfis de inspiração só com posts analisados (1): @referencia1')
    expect(text).not.toContain('Rivais (')
    expect(text).not.toContain('Referências (')
    expect(getWorkspaceDef.output.safeParse(data).success).toBe(true)
  })

  it('sem conta própria e seguidores desconhecidos → null com null_reason', async () => {
    const u = await user('Workspace Vazio')
    let res = await runTool(getWorkspaceDef, {}, tc(u))
    expect((res.structuredContent as any).me).toBeNull()
    expect((res.structuredContent as any).platforms).toEqual([])
    await addAccount(u.companyId, 'own', 'semsnapshot')
    res = await runTool(getWorkspaceDef, {}, tc(u))
    expect((res.structuredContent as any).me.profiles[0]).toMatchObject({
      followers: null,
      followers_null_reason: 'not_provided',
    })
  })

  it('entrada inválida → isError invalid_body; company ambígua → company_required com opções', async () => {
    const u = await user('Uma de Duas')
    await addCompany(u, 'Duas de Duas')
    let res = await runTool(getWorkspaceDef, { company: 42 }, tc(u))
    expect(res.isError).toBe(true)
    expect(res.errorCode).toBe('invalid_body')
    expect(res._meta).toMatchObject({ code: 'invalid_body' })

    res = await runTool(getWorkspaceDef, {}, tc(u))
    expect(res.isError).toBe(true)
    expect(res.errorCode).toBe('company_required')
    expect(res.companyId).toBeNull()
    expect(res.structuredContent).toBeUndefined()
    const meta = res._meta as { code: string; options: { name: string }[] }
    expect(meta.code).toBe('company_required')
    expect(meta.options.map((o) => o.name).sort()).toEqual(['Duas de Duas', 'Uma de Duas'])
    expect(res.content[0].text).toMatch(/^\[company_required\] /)
    expect(res.content[0].text).toContain('Uma de Duas')
    expect(res.content[0].text).toContain('company')
  })

  it('get_workspace é leitura e declara descrição e schemas', () => {
    expect(getWorkspaceDef.annotations.readOnlyHint).toBe(true)
    expect(getWorkspaceDef.description).toMatch(/início da conversa/)
  })

  it('getWorkspace direto pela company do contexto', async () => {
    const u = await user('Direto')
    const data = await getWorkspace(deps, {
      userId: u.userId,
      companyId: u.companyId,
      isPlatformAdmin: false,
      actingAsAdmin: false,
      origin: 'mcp',
      originDetail: null,
    })
    expect(data.company.name).toBe('Direto')
  })

  // F — a fonte da coleta de cada conta própria (oficial só com conexão ativa e o escopo básico).
  it('me.profiles[].source: official com o Instagram conectado e o escopo básico; apify sem isso', async () => {
    const ctxOf = (u: U) => ({ userId: u.userId, companyId: u.companyId, isPlatformAdmin: false, actingAsAdmin: false, origin: 'mcp' as const, originDetail: null })
    const connect = (companyId: string, accountId: string, scopes: string[]) => adminSql`
      insert into platform_connection (company_id, platform, account_id, external_user_id, scopes, token_ciphertext, expires_at, origin)
      values (${companyId}, 'instagram', ${accountId}, 'x', ${scopes}, 'v1.x', now() + interval '50 days', 'web')`
    const a = await user('Fonte oficial')
    await connect(a.companyId, await addAccount(a.companyId, 'own', 'oficial'), ['instagram_business_basic'])
    expect((await getWorkspace(deps, ctxOf(a))).me!.profiles.map((p) => p.source)).toEqual(['official'])
    const b = await user('Fonte sem escopo')
    await connect(b.companyId, await addAccount(b.companyId, 'own', 'semescopo'), ['instagram_business_content_publish'])
    expect((await getWorkspace(deps, ctxOf(b))).me!.profiles.map((p) => p.source)).toEqual(['apify'])
    const c = await user('Fonte limitada')
    await addAccount(c.companyId, 'own', 'limitada')
    expect((await getWorkspace(deps, ctxOf(c))).me!.profiles.map((p) => p.source)).toEqual(['apify'])
  })

  it('devolve os 10 playbooks e o resumo aponta para get_playbook', async () => {
    const u = await user('Playbooks')
    const data = await getWorkspace(deps, {
      userId: u.userId,
      companyId: u.companyId,
      isPlatformAdmin: false,
      actingAsAdmin: false,
      origin: 'mcp',
      originDetail: null,
    })
    expect(data.playbooks).toHaveLength(10)
    expect(data.playbooks.map((p) => p.name)).toContain('desenvolver_ideia')
    expect(data.playbooks[0]).toEqual({ name: expect.any(String), title: expect.any(String), when_to_use: expect.any(String) })
    expect(summarizeWorkspace(data)).toContain('Playbooks (chame `get_playbook`): ')
  })

  const ctxOf = (u: U) => ({
    userId: u.userId,
    companyId: u.companyId,
    isPlatformAdmin: false,
    actingAsAdmin: false,
    origin: 'mcp' as const,
    originDetail: null,
  })

  it('week_quota: meta pelo piso, agendados e publicados da semana, e a linha do resumo', async () => {
    const u = await user('Cota MCP')
    await adminSql`insert into business_profile (company_id, weekly_videos) values (${u.companyId}, '2-3')`
    await adminSql`insert into pipeline_card (company_id, title, origin, planned_for) values (${u.companyId}, 'a', 'web', now())`
    await adminSql`insert into pipeline_card (company_id, title, origin, status, planned_for)
      values (${u.companyId}, 'b', 'web', 'published', now())`
    const data = await getWorkspace(deps, ctxOf(u))
    expect(data.week_quota).toMatchObject({ target: 2, planned: 1, published: 1, remaining: 0 })
    expect(data.week_quota.week_start).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(new Date(`${data.week_quota.week_start}T12:00:00Z`).getUTCDay()).toBe(1)
    const [, mm, dd] = data.week_quota.week_start.split('-')
    const [, em, ed] = data.week_quota.week_end.split('-')
    expect(summarizeWorkspace(data)).toContain(`Semana ${dd}/${mm}–${ed}/${em}: meta 2, 1 publicado, 1 agendado, falta 0.`)
  })

  it('week_quota sem meta: target e remaining nulos', async () => {
    const u = await user('Cota Sem Meta')
    const data = await getWorkspace(deps, ctxOf(u))
    expect(data.week_quota).toMatchObject({ target: null, remaining: null, planned: 0, published: 0 })
    expect(summarizeWorkspace(data)).toContain('meta não informada (weekly_videos)')
  })

  it('guia de voz no resumo: não gerado, automático e editado', async () => {
    const u = await user('Guia Resumo')
    let data = await getWorkspace(deps, ctxOf(u))
    expect(data.business_profile.voice_guide).toBeNull()
    expect(summarizeWorkspace(data)).toContain('Guia de voz: ainda não gerado (precisa de 5 posts próprios analisados)')
    await adminSql`insert into business_profile (company_id, voice_guide, voice_guide_source) values (${u.companyId}, 'g', 'auto')`
    data = await getWorkspace(deps, ctxOf(u))
    expect(data.business_profile.voice_guide).toBe('auto')
    expect(summarizeWorkspace(data)).toContain('Guia de voz: automático')
    await adminSql`update business_profile set voice_guide_source = 'manual' where company_id = ${u.companyId}`
    data = await getWorkspace(deps, ctxOf(u))
    expect(data.business_profile.voice_guide).toBe('manual')
    expect(summarizeWorkspace(data)).toContain('Guia de voz: editado pela pessoa')
    // Guia automático sozinho não conta como perfil preenchido.
    expect(data.business_profile.summary).toBeNull()
  })
})

// A — ciclo de aprendizado: card parado e origem do brief.
describe('stale_cards e brief automático', () => {
  const ctxOf = (u: U, companyId = u.companyId, admin = false) => ({
    userId: u.userId,
    companyId,
    isPlatformAdmin: admin,
    actingAsAdmin: admin,
    origin: 'mcp' as const,
    originDetail: null,
  })

  it('conta parados há mais de 7 dias (fora publicado, planejado no futuro e recente), até 5, mais antigo primeiro', async () => {
    const u = await user('Parados')
    for (const [i, d] of [10, 12, 14, 16, 18].entries()) await card(u.companyId, { title: `Parado ${i}`, status: 'idea', updatedDaysAgo: d })
    const oldest = await card(u.companyId, { title: 'Mais antigo', status: 'script', updatedDaysAgo: 20 })
    await card(u.companyId, { title: 'Publicado', status: 'published', updatedDaysAgo: 30 })
    await card(u.companyId, { title: 'Agendado', status: 'ready', updatedDaysAgo: 30, plannedInDays: 14 })
    const missed = await card(u.companyId, { title: 'Data perdida', status: 'script', updatedDaysAgo: 9, plannedInDays: -2 })
    await card(u.companyId, { title: 'Recente', status: 'idea', updatedDaysAgo: 3 })

    const data = await getWorkspace(deps, ctxOf(u))
    expect(data.stale_cards.count).toBe(7)
    expect(data.stale_cards.threshold_days).toBe(7)
    expect(data.stale_cards.items).toHaveLength(5)
    expect(data.stale_cards.items[0]).toEqual({ id: oldest, title: 'Mais antigo', status: 'script', platform: 'instagram', days_stale: 20 })
    const titles = data.stale_cards.items.map((c) => c.title)
    for (const t of ['Publicado', 'Agendado', 'Recente']) expect(titles).not.toContain(t)
    const missedList = (await getWorkspace(deps, ctxOf(u))).stale_cards
    expect(missedList.count).toBe(7) // "Data perdida" conta (9 dias, planned_for no passado)
    expect(missed).toBeTruthy()
    expect(summarizeWorkspace(data)).toContain(
      'Cards parados há mais de 7 dias: 7 (o mais antigo: "Mais antigo" em roteiro há 20 d). Pergunte se a pessoa quer retomar, adaptar ou apagar; não mexa sem o "sim".',
    )
    const text = summarizeWorkspace(data)
    expect(text.indexOf('Cards parados')).toBe(text.indexOf('Pipeline:') + text.slice(text.indexOf('Pipeline:')).indexOf('\n') + 1)
  })

  it('sem parados: count 0 e nenhuma linha no texto', async () => {
    const u = await user('Sem parados')
    await card(u.companyId, { title: 'Novo', status: 'idea' })
    const data = await getWorkspace(deps, ctxOf(u))
    expect(data.stale_cards).toEqual({ count: 0, threshold_days: 7, items: [] })
    expect(summarizeWorkspace(data)).not.toContain('Cards parados')
  })

  it('superadmin numa company não vê os parados de outra', async () => {
    const a = await user('Parados A')
    const b = await user('Parados B')
    await card(b.companyId, { title: 'Do B', status: 'idea', updatedDaysAgo: 30 })
    await makePlatformAdmin(a.userId)
    const data = await getWorkspace(deps, ctxOf(a, a.companyId, true))
    expect(data.stale_cards.count).toBe(0)
  })

  it('content_briefs[].automatic', async () => {
    const u = await user('Briefs')
    await adminSql`
      insert into public.content_brief (company_id, platform, body, origin, origin_detail)
      values (${u.companyId}, 'instagram', 'auto', 'automation', 'weekly_brief'), (${u.companyId}, 'linkedin', 'manual', 'mcp', 'weekly_brief')`
    const data = await getWorkspace(deps, ctxOf(u))
    expect(data.content_briefs.map((b) => [b.platform, b.automatic])).toEqual([
      ['instagram', true],
      ['linkedin', false],
    ])
  })
})
