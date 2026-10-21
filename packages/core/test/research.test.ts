import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import {
  ActionError,
  ARCHETYPE_NAMES,
  createPipelineCard,
  getDailyResearch,
  runDailyResearch,
  type ActionDeps,
  type JobsPort,
  type RequestContext,
} from '../src/index.js'

type U = { userId: string; companyId: string }
type PortCall = { method: string; args: Record<string, unknown> }

let sql: Sql
const created: string[] = []

beforeAll(() => {
  sql = createSql(databaseUrl)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

async function user(): Promise<U> {
  const u = await createTestUser()
  created.push(u.userId)
  return u
}

function ctxOf(u: U, origin: RequestContext['origin'] = 'web', originDetail: string | null = null): RequestContext {
  return { userId: u.userId, companyId: u.companyId, isPlatformAdmin: false, actingAsAdmin: false, origin, originDetail }
}

function fakeDeps() {
  const calls: PortCall[] = []
  const jobs = {
    enqueueResearch: async (args: Record<string, unknown>) => {
      calls.push({ method: 'enqueueResearch', args })
      return { jobId: randomUUID() }
    },
  } as unknown as JobsPort
  const deps: ActionDeps = { sql, jobs }
  return { deps, calls }
}

async function expectActionError(p: Promise<unknown>, code: ActionError['code']) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  )
  expect(err).toBeInstanceOf(ActionError)
  expect((err as ActionError).code).toBe(code)
}

const spToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const shift = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

async function insertRun(u: U, runDate: string, createdAt = new Date().toISOString()): Promise<string> {
  const [r] = await adminSql<{ id: string }[]>`
    insert into public.research_run (company_id, run_date, plan, source_stats, evaluated_count, skipped_repeats, model, origin, created_at)
    values (${u.companyId}, ${runDate}, '{}'::jsonb, ${adminSql.json({ x: { count: 3 }, github: { count: 0, error: 'boom' } })}, 12, 2, 'm', 'automation', ${createdAt})
    returning id`
  return r!.id
}

async function insertItem(u: U, runId: string, url: string, source: 'x' | 'reddit' | 'web' | 'github' = 'x'): Promise<string> {
  const [r] = await adminSql<{ id: string }[]>`
    insert into public.research_item (company_id, run_id, source, url, title, author, metrics)
    values (${u.companyId}, ${runId}, ${source}, ${url}, ${`t-${url}`}, 'autor', ${adminSql.json({ likes: 10 })}) returning id`
  return r!.id
}

async function insertIdea(u: U, runId: string, rank: number, itemIds: string[], title = `Ideia ${rank}`): Promise<string> {
  const [r] = await adminSql<{ id: string }[]>`
    insert into public.research_idea (company_id, run_id, rank, title, archetypes, decision, why, angle, item_ids)
    values (${u.companyId}, ${runId}, ${rank}, ${title}, ${[1, 6]}, 'make', 'porquê', 'ângulo', ${itemIds}) returning id`
  return r!.id
}

describe('ARCHETYPE_NAMES', () => {
  it('tem os 8 arquétipos', () => {
    expect(Object.keys(ARCHETYPE_NAMES)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8'])
    expect(ARCHETYPE_NAMES[1]).toBe('Alguém construiu X')
    expect(ARCHETYPE_NAMES[8]).toBe('Automação divertida')
  })
})

describe('runDailyResearch', () => {
  it('enfileira com a origem do contexto', async () => {
    const u = await user()
    const { deps, calls } = fakeDeps()
    const res = await runDailyResearch(deps, ctxOf(u, 'mcp', 'ChatGPT'))
    expect(res).toMatchObject({ alreadyRunning: false })
    expect(res.jobId).toBeTruthy()
    expect(calls).toEqual([
      { method: 'enqueueResearch', args: { companyId: u.companyId, origin: 'mcp', originDetail: 'ChatGPT', createdBy: u.userId } },
    ])
  })

  it.each(['queued', 'running'])('com job research_day %s da company devolve o mesmo e alreadyRunning', async (status) => {
    const u = await user()
    const other = await user()
    // job de outra company e job já terminado não contam
    await adminSql`insert into public.job (company_id, kind, status, origin) values (${other.companyId}, 'research_day', 'running', 'web')`
    await adminSql`insert into public.job (company_id, kind, status, origin) values (${u.companyId}, 'research_day', 'succeeded', 'web')`
    const [j] = await adminSql<{ id: string }[]>`
      insert into public.job (company_id, kind, status, origin) values (${u.companyId}, 'research_day', ${status}, 'web') returning id`
    const { deps, calls } = fakeDeps()
    expect(await runDailyResearch(deps, ctxOf(u))).toEqual({ jobId: j!.id, alreadyRunning: true })
    expect(calls).toHaveLength(0)
  })

  it('outra company com job ativo não bloqueia', async () => {
    const u = await user()
    const other = await user()
    await adminSql`insert into public.job (company_id, kind, status, origin) values (${other.companyId}, 'research_day', 'running', 'web')`
    const { deps, calls } = fakeDeps()
    expect((await runDailyResearch(deps, ctxOf(u))).alreadyRunning).toBe(false)
    expect(calls).toHaveLength(1)
  })
})

describe('getDailyResearch', () => {
  it('sem run na company → null', async () => {
    const u = await user()
    expect(await getDailyResearch(fakeDeps().deps, ctxOf(u))).toBeNull()
  })

  it('sem date devolve a run mais recente de hoje (SP), ideias por rank e fontes na ordem de item_ids', async () => {
    const u = await user()
    const today = spToday()
    const old = await insertRun(u, today, new Date(Date.now() - 3600_000).toISOString())
    await insertIdea(u, old, 1, [], 'Da run velha')
    const runId = await insertRun(u, today)
    const i1 = await insertItem(u, runId, 'https://x.com/1')
    const i2 = await insertItem(u, runId, 'https://example.com/2', 'web')
    const i3 = await insertItem(u, runId, 'https://x.com/3')
    await insertIdea(u, runId, 2, [i3], 'Segunda')
    await insertIdea(u, runId, 1, [i2, i1], 'Primeira')
    await adminSql`update public.research_run set also_noted = ${adminSql.json([{ title: 'Fora', skip_reason: 'repetido', item_ids: [i3] }])} where id = ${runId}`

    const r = (await getDailyResearch(fakeDeps().deps, ctxOf(u)))!
    expect(r.date).toBe(today)
    expect(r.requested_date).toBeNull()
    expect(r.run).toMatchObject({
      id: runId,
      evaluated_count: 12,
      skipped_repeats: 2,
      source_stats: { x: { count: 3 }, github: { count: 0, error: 'boom' } },
    })
    expect(r.run.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(r.ideas.map((i) => [i.rank, i.title])).toEqual([
      [1, 'Primeira'],
      [2, 'Segunda'],
    ])
    expect(r.ideas[0]).toMatchObject({ archetypes: [1, 6], decision: 'make', why: 'porquê', angle: 'ângulo' })
    expect(r.ideas[0]!.sources.map((s) => s.url)).toEqual(['https://example.com/2', 'https://x.com/1'])
    expect(r.ideas[0]!.sources[0]).toMatchObject({ source: 'web', title: 't-https://example.com/2', author: 'autor', metrics: { likes: 10 } })
    expect(r.also_noted).toEqual([
      { title: 'Fora', skip_reason: 'repetido', sources: [expect.objectContaining({ url: 'https://x.com/3' })] },
    ])
  })

  it('date sem run cai na última anterior com requested_date; previous/next são os dias vizinhos com run', async () => {
    const u = await user()
    const today = spToday()
    const d1 = shift(today, -10)
    const d2 = shift(today, -6)
    const d3 = shift(today, -2)
    const r1 = await insertRun(u, d1)
    const r2 = await insertRun(u, d2)
    await insertRun(u, d3)
    const { deps } = fakeDeps()

    const exact = (await getDailyResearch(deps, ctxOf(u), { date: d2 }))!
    expect(exact).toMatchObject({ date: d2, requested_date: null, previous_date: d1, next_date: d3 })
    expect(exact.run.id).toBe(r2)

    const fallback = (await getDailyResearch(deps, ctxOf(u), { date: shift(today, -4) }))!
    expect(fallback).toMatchObject({ date: d2, requested_date: shift(today, -4), previous_date: d1, next_date: d3 })

    const first = (await getDailyResearch(deps, ctxOf(u), { date: d1 }))!
    expect(first).toMatchObject({ previous_date: null, next_date: d2 })
    expect(first.run.id).toBe(r1)

    // sem date e sem run hoje: cai na mais recente (d3), com a data pedida (hoje)
    const noDate = (await getDailyResearch(deps, ctxOf(u)))!
    expect(noDate).toMatchObject({ date: d3, requested_date: today, next_date: null })
  })

  it('date anterior à primeira run cai na próxima, com requested_date', async () => {
    const u = await user()
    const today = spToday()
    const first = shift(today, -5)
    const rFirst = await insertRun(u, first)
    await insertRun(u, shift(today, -3))
    const requested = shift(today, -20)
    const res = (await getDailyResearch(fakeDeps().deps, ctxOf(u), { date: requested }))!
    expect(res).toMatchObject({ date: first, requested_date: requested, previous_date: null, next_date: shift(today, -3) })
    expect(res.run.id).toBe(rFirst)
  })

  it('outra company não aparece', async () => {
    const a = await user()
    const b = await user()
    const today = spToday()
    const rb = await insertRun(b, today)
    await insertIdea(b, rb, 1, [], 'Segredo')
    expect(await getDailyResearch(fakeDeps().deps, ctxOf(a))).toBeNull()
    const ra = await insertRun(a, shift(today, -1))
    const res = (await getDailyResearch(fakeDeps().deps, ctxOf(a)))!
    expect(res.run.id).toBe(ra)
    expect(res.ideas).toEqual([])
  })

  it('date inválida → invalid_body', async () => {
    const u = await user()
    const { deps } = fakeDeps()
    for (const date of ['2026-13-40', 'ontem', '2026-02-30', '']) {
      await expectActionError(getDailyResearch(deps, ctxOf(u), { date }), 'invalid_body')
    }
  })
})

describe('createPipelineCard com sourceResearchIdeaId', () => {
  const card = { platform: 'instagram', title: 'X', format: 'reel' } as const

  it('grava source_type research e o vínculo com a ideia', async () => {
    const u = await user()
    const runId = await insertRun(u, spToday())
    const ideaId = await insertIdea(u, runId, 1, [])
    const row = await createPipelineCard(fakeDeps().deps, ctxOf(u), { ...card, sourceResearchIdeaId: ideaId })
    expect(row).toMatchObject({ sourceType: 'research', sourceResearchIdeaId: ideaId, sourcePostId: null, sourceRedditPostId: null })
  })

  it('ideia de outra company ou id inválido → not_found', async () => {
    const a = await user()
    const b = await user()
    const theirs = await insertIdea(b, await insertRun(b, spToday()), 1, [])
    const { deps } = fakeDeps()
    await expectActionError(createPipelineCard(deps, ctxOf(a), { ...card, sourceResearchIdeaId: theirs }), 'not_found')
    await expectActionError(createPipelineCard(deps, ctxOf(a), { ...card, sourceResearchIdeaId: 'nao-e-uuid' }), 'not_found')
  })

  it('com sourcePostId junto → invalid_body', async () => {
    const u = await user()
    const ideaId = await insertIdea(u, await insertRun(u, spToday()), 1, [])
    await expectActionError(
      createPipelineCard(fakeDeps().deps, ctxOf(u), { ...card, sourceResearchIdeaId: ideaId, sourcePostId: randomUUID() }),
      'invalid_body',
    )
  })
})
