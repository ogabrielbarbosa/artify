import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import type { JobsPort } from '../../src/index.js'
import { PROMPTS, getPrompt } from '../../src/mcp/prompts.js'
import { TOOLS } from '../../src/mcp/index.js'
import { makeCaller, type U } from './helpers.js'

let sql: Sql
let call: ReturnType<typeof makeCaller>
let a: U
let empty: U
let runId: string
let ideaId: string
let otherIdeaId: string
let enqueued = 0
const created: string[] = []

const spToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

const jobs = new Proxy({} as JobsPort, {
  get:
    (_t, method: keyof JobsPort) =>
    async (args: Record<string, any>) => {
      if (method !== 'enqueueResearch') throw new Error(`inesperado: ${method}`)
      enqueued++
      const [row] = await adminSql<{ id: string }[]>`
        insert into public.job (company_id, kind, origin, origin_detail, created_by)
        values (${args.companyId}, 'research_day', ${args.origin}, ${args.originDetail}, ${args.createdBy}) returning id`
      return { jobId: row!.id }
    },
})

async function seed(u: U) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into public.research_run (company_id, run_date, plan, source_stats, evaluated_count, skipped_repeats, model, origin)
    values (${u.companyId}, ${spToday()}, '{}'::jsonb,
      ${adminSql.json({ x: { count: 12 }, reddit: { count: 5 }, github: { count: 3 }, web: { count: 7 } })}, 40, 4, 'm', 'automation')
    returning id`
  const [item] = await adminSql<{ id: string }[]>`
    insert into public.research_item (company_id, run_id, source, url, title, author, metrics)
    values (${u.companyId}, ${r!.id}, 'x', 'https://x.com/fulano/status/1', 'Post do X', 'fulano', ${adminSql.json({ likes: 1500 })})
    returning id`
  const [idea] = await adminSql<{ id: string }[]>`
    insert into public.research_idea (company_id, run_id, rank, title, archetypes, decision, why, angle, item_ids)
    values (${u.companyId}, ${r!.id}, 1, 'Agente que faz X', ${[1, 6]}, 'make', 'Todo mundo quer ver e dá para demonstrar', 'Mostre o antes e depois', ${[item!.id]})
    returning id`
  return { runId: r!.id, ideaId: idea!.id }
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  call = makeCaller(sql, jobs)
  a = await createTestUser({ companyName: 'Pesquisa A' })
  empty = await createTestUser({ companyName: `Pesquisa vazia ${randomUUID().slice(0, 6)}` })
  const b = await createTestUser({ companyName: `Pesquisa B ${randomUUID().slice(0, 6)}` })
  created.push(a.userId, empty.userId, b.userId)
  ;({ runId, ideaId } = await seed(a))
  otherIdeaId = (await seed(b)).ideaId
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('tools da pesquisa do dia', () => {
  it('tools/list tem as duas novas e nenhuma do Reddit', () => {
    const names = TOOLS.map((t) => t.name)
    expect(names).toContain('get_daily_research')
    expect(names).toContain('run_daily_research')
    for (const gone of ['list_reddit_posts', 'add_subreddit', 'remove_subreddit', 'sync_reddit']) expect(names).not.toContain(gone)
    expect(TOOLS.find((t) => t.name === 'get_daily_research')!.annotations.readOnlyHint).toBe(true)
  })

  it('get_daily_research devolve as ideias em structuredContent e o texto no formato do Top 10', async () => {
    const res = await call('get_daily_research', {}, a)
    expect(res.isError).toBeUndefined()
    const d = res.structuredContent as Record<string, any>
    expect(d.research.run.id).toBe(runId)
    expect(d.research.ideas).toHaveLength(1)
    expect(d.research.ideas[0]).toMatchObject({ id: ideaId, rank: 1, decision: 'make' })
    const text = res.content[0].text
    expect(text).toContain('Fontes: X 12 · Reddit 5 · GitHub 3 · Notícias 7 → 1 ideias · 4 repetidas filtradas')
    expect(text).toContain('### 1. Agente que faz X')
    expect(text).toContain('https://x.com/fulano/status/1')
    expect(text).toContain('Alguém construiu X, Nova capacidade')
    expect(text).toContain('Por que é um vídeo')
    expect(text).toContain('Ângulo sugerido')
    expect(text).toContain(ideaId)
  })

  it('get_daily_research com data inválida → invalid_body; sem run → texto orienta e research null', async () => {
    expect((await call('get_daily_research', { date: '2026-13-45' }, a))._meta?.code).toBe('invalid_body')
    const res = await call('get_daily_research', {}, empty)
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent.research).toBeNull()
    expect(res.content[0].text).toMatch(/4h/)
    expect(res.content[0].text).toContain('run_daily_research')
  })

  it('run_daily_research enfileira uma vez e orienta o get_job', async () => {
    const before = enqueued
    const res = await call('run_daily_research', {}, empty)
    expect(res.isError).toBeUndefined()
    expect(enqueued).toBe(before + 1)
    const jobId = res.structuredContent.job_id as string
    expect(res.content[0].text).toContain(jobId)
    expect(res.content[0].text).toContain('wait_seconds')
    expect(res.structuredContent.already_running).toBe(false)
    // segunda chamada com o job ainda na fila devolve o mesmo, sem enfileirar de novo
    const again = await call('run_daily_research', {}, empty)
    expect(again.structuredContent).toMatchObject({ job_id: jobId, already_running: true })
    expect(enqueued).toBe(before + 1)
  })
})

describe('card a partir de ideia da pesquisa', () => {
  it('create_pipeline_card com source_research_idea_id grava source_type research e get_pipeline_card mostra a ideia', async () => {
    const res = await call(
      'create_pipeline_card',
      { title: 'Agente que faz X', platform: 'instagram', format: 'reel', source_research_idea_id: ideaId },
      a,
    )
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent).toMatchObject({ source_type: 'research', source_research_idea_id: ideaId })
    const got = await call('get_pipeline_card', { card_id: res.structuredContent.id as string }, a)
    const d = got.structuredContent as Record<string, any>
    expect(d.source_research_idea).toMatchObject({ id: ideaId, title: 'Agente que faz X', angle: 'Mostre o antes e depois' })
    expect(d.source_research_idea.sources[0].url).toBe('https://x.com/fulano/status/1')
    expect(got.content[0].text).toContain('Ideia da pesquisa de origem')
    expect(got.content[0].text).toContain('Mostre o antes e depois')
    expect(got.content[0].text).toContain('https://x.com/fulano/status/1')
    expect(got.content[0].text).not.toContain('Sem post de origem')
  })

  it('create_pipeline_cards aceita a ideia por card; ideia de outra company → not_found', async () => {
    const ok = await call(
      'create_pipeline_cards',
      { cards: [{ title: 'Outro', platform: 'linkedin', format: 'text', source_research_idea_id: ideaId }] },
      a,
    )
    expect(ok.isError).toBeUndefined()
    expect((ok.structuredContent.cards as any[])[0].source_type).toBe('research')
    const bad = await call(
      'create_pipeline_card',
      { title: 'x', platform: 'instagram', format: 'reel', source_research_idea_id: otherIdeaId },
      a,
    )
    expect(bad._meta?.code).toBe('not_found')
  })
})

describe('prompts com a pesquisa do dia', () => {
  it('pesquisa_do_dia usa get_daily_research e source_research_idea_id, sem Reddit', () => {
    const text = getPrompt('pesquisa_do_dia')!.render({})
    expect(text).toContain('get_daily_research')
    expect(text).toContain('source_research_idea_id')
    expect(text).toContain('run_daily_research')
    expect(text).not.toMatch(/list_reddit_posts|sync_reddit|subreddit/i)
  })

  it('nenhum prompt cita ferramenta do Reddit', () => {
    for (const p of PROMPTS) expect(p.render({}), p.name).not.toMatch(/list_reddit_posts|sync_reddit|subreddit/i)
  })

  it('gerar_ideias tem a pesquisa do dia como fonte', () => {
    const text = getPrompt('gerar_ideias')!.render({ fonte: 'pesquisa' })
    expect(text).toContain('get_daily_research')
    expect(text).not.toMatch(/reddit/i)
  })
})
