import { readFileSync } from 'node:fs'
import { eq } from 'drizzle-orm'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { schema } from '@repo/db'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { cancelJob } from '../src/cancel.js'
import { researchDay } from '../src/handlers/research.js'
import { saoPauloDate } from '../src/research/dates.js'
import { saveResearchRun } from '../src/research/store.js'
import { createJob } from '../src/store/jobs.js'
import { endTestSql, fakeAI, fakeDeps, fakeReddit, fakeTrends, FIXED_NOW, testSql } from './fakes.js'
import { created, db, getJob, newCompany } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

const json = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'))
const planFixture = json('research-plan')
const evaluationFixture = json('research-evaluation')

const searchWeb = async (q: string) => ({
  summary: `Resumo de ${q}`,
  sources: [{ url: `https://exemplo.com/${encodeURIComponent(q)}`, title: `Título ${q}`, snippet: 'trecho' }],
})

/** Primeira chamada de `structured` é o plano; a segunda, a avaliação. */
function structuredFake(evaluation: unknown = evaluationFixture) {
  return vi.fn(async (a: { system: string }) => (a.system.includes('Avaliação') ? evaluation : planFixture)) as any
}

async function setup(opts: { niche?: string | null } = {}) {
  const u = await newCompany()
  if (opts.niche !== null) await adminSql`update public.company set niche = ${opts.niche ?? 'confeitaria'} where id = ${u.companyId}`
  const jobId = await createJob(testSql(), {
    companyId: u.companyId,
    kind: 'research_day',
    origin: 'automation',
    originDetail: 'daily_research',
    createdBy: null,
  })
  const data = { companyId: u.companyId, jobId, origin: 'automation' as const, originDetail: 'daily_research', createdBy: null }
  return { u, jobId, data }
}

const runsOf = (companyId: string) => db().select().from(schema.researchRun).where(eq(schema.researchRun.companyId, companyId))
const itemsOf = (companyId: string) => db().select().from(schema.researchItem).where(eq(schema.researchItem.companyId, companyId))
const ideasOf = (companyId: string) => db().select().from(schema.researchIdea).where(eq(schema.researchIdea.companyId, companyId))

describe('researchDay', () => {
  it('caminho feliz: grava run, itens e ideias ranqueadas', async () => {
    const { u, jobId, data } = await setup()
    const trends = fakeTrends()
    const deps = fakeDeps({ trends, reddit: fakeReddit(), ai: fakeAI({ structured: structuredFake(), searchWeb }) })
    await researchDay(deps, data)

    const [run] = await runsOf(u.companyId)
    const items = await itemsOf(u.companyId)
    expect(run).toBeDefined()
    expect(run!.runDate).toBe(saoPauloDate(FIXED_NOW))
    expect(run!.evaluatedCount).toBe(items.length)
    expect(run!.skippedRepeats).toBe(4)
    expect(run!.model).toBe('fake-model')
    expect(run!.jobId).toBe(jobId)
    expect(run!.origin).toBe('automation')
    expect((run!.sourceStats as any).x.count).toBeGreaterThan(0)
    expect(items.length).toBeGreaterThan(0)

    const urlOf = (id: string) => items.find((i) => i.id === id)!
    const ideas = (await ideasOf(u.companyId)).sort((a, b) => a.rank - b.rank)
    expect(ideas.map((i) => i.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(ideas.map((i) => i.title)).not.toContain('Tema fantasma')
    expect(ideas[0]!.title).toBe('Tema A')
    expect(ideas[0]!.itemIds).toHaveLength(1)
    expect(urlOf(ideas[0]!.itemIds[0]!).source).toBe('x')
    const h = ideas.find((i) => i.title === 'Tema H')!
    expect(h.itemIds).toHaveLength(1)
    expect(urlOf(h.itemIds[0]!).source).toBe('reddit')
    expect(ideas.find((i) => i.title === 'Tema J')!.itemIds.map((id) => urlOf(id).source)).toEqual(['web'])

    const noted = run!.alsoNoted as { title: string; skip_reason: string; item_ids: string[] }[]
    expect(noted.map((n) => n.title)).toEqual(['Anotado 1', 'Anotado 2', 'Anotado 3'])
    expect(noted[1]!.item_ids).toHaveLength(1)
    expect(noted[0]!.item_ids.every((id) => items.some((i) => i.id === id))).toBe(true)

    expect((await getJob(jobId)).status).toBe('succeeded')
  })

  it('run_date em SP: 01h30 UTC ainda é o dia anterior', async () => {
    const { u, data } = await setup()
    const deps = fakeDeps({
      now: () => new Date('2026-10-21T01:30:00Z'),
      ai: fakeAI({ structured: structuredFake(), searchWeb }),
    })
    await researchDay(deps, data)
    expect((await runsOf(u.companyId))[0]!.runDate).toBe('2026-10-20')
  })

  it('sem contexto: job falha com no_context e nada é chamado', async () => {
    const { u, jobId, data } = await setup({ niche: null })
    const trends = fakeTrends()
    const fetchTop = vi.fn(async () => [])
    const structured = structuredFake()
    const deps = fakeDeps({ trends, reddit: { fetchTop }, ai: fakeAI({ structured, searchWeb }) })
    await researchDay(deps, data)

    const job = await getJob(jobId)
    expect(job.status).toBe('failed')
    expect(job.error).toBe('no_context')
    expect(trends.calls.searchTweets).toHaveLength(0)
    expect(fetchTop).not.toHaveBeenCalled()
    expect(structured).not.toHaveBeenCalled()
    expect(await runsOf(u.companyId)).toHaveLength(0)
  })

  it('todas as fontes falham: lança all_sources_failed e não grava', async () => {
    const { u, data } = await setup()
    const deps = fakeDeps({
      trends: fakeTrends({ failTweets: true, failGithub: true }),
      reddit: {
        async fetchTop() {
          throw new Error('reddit down')
        },
      },
      ai: fakeAI({
        structured: structuredFake(),
        searchWeb: async () => {
          throw new Error('web down')
        },
      }),
    })
    await expect(researchDay(deps, data)).rejects.toThrow('all_sources_failed')
    expect(await runsOf(u.companyId)).toHaveLength(0)
  })

  it('retry não duplica: avaliação lança na 1ª, passa na 2ª', async () => {
    const { u, jobId, data } = await setup()
    let evaluations = 0
    const structured = vi.fn(async (a: { system: string }) => {
      if (!a.system.includes('Avaliação')) return planFixture
      if (++evaluations === 1) throw new Error('gemini 503')
      return evaluationFixture
    }) as any
    const deps = fakeDeps({ ai: fakeAI({ structured, searchWeb }) })
    await expect(researchDay(deps, data)).rejects.toThrow('gemini 503')
    expect(await runsOf(u.companyId)).toHaveLength(0)
    expect(await itemsOf(u.companyId)).toHaveLength(0)
    expect((await getJob(jobId)).status).toBe('running')

    await researchDay(deps, data)
    const [run] = await runsOf(u.companyId)
    expect(await runsOf(u.companyId)).toHaveLength(1)
    expect(await itemsOf(u.companyId)).toHaveLength(run!.evaluatedCount)
    expect((await getJob(jobId)).status).toBe('succeeded')
  })

  it('reprocessar o mesmo job (retry depois de gravar) substitui a run', async () => {
    const { u, data } = await setup()
    const deps = fakeDeps({ ai: fakeAI({ structured: structuredFake(), searchWeb }) })
    await researchDay(deps, data)
    await researchDay(deps, data)
    expect(await runsOf(u.companyId)).toHaveLength(1)
    expect(await ideasOf(u.companyId)).toHaveLength(9)
  })

  it('cancelado logo antes de gravar: saveResearchRun não grava a run (I)', async () => {
    const { u, jobId, data } = await setup()
    await cancelJob(testSql(), { jobId, canceledBy: u.userId })
    const saved = await saveResearchRun(testSql(), {
      ...data,
      runDate: saoPauloDate(FIXED_NOW),
      plan: planFixture,
      stats: {} as never,
      items: [],
      evaluation: { ideas: [], skipped_repeats: 0 } as never,
      model: 'm',
    })
    expect(saved).toBeNull()
    expect(await runsOf(u.companyId)).toHaveLength(0)
  })

  it('dedupe vai ao prompt: títulos das ideias de ontem', async () => {
    const { u, data } = await setup()
    const [prev] = await db()
      .insert(schema.researchRun)
      .values({ companyId: u.companyId, runDate: '2026-10-13', plan: {}, sourceStats: {}, evaluatedCount: 0, model: 'fake', origin: 'automation' })
      .returning({ id: schema.researchRun.id })
    await db()
      .insert(schema.researchIdea)
      .values({ companyId: u.companyId, runId: prev!.id, rank: 1, title: 'Tema X', archetypes: [1], decision: 'make', why: 'x', angle: 'y', itemIds: [] })
    const structured = structuredFake()
    await researchDay(fakeDeps({ ai: fakeAI({ structured, searchWeb }) }), data)
    const evalCall = structured.mock.calls.map((c: any[]) => c[0]).find((a: any) => a.system.includes('Avaliação'))
    expect(evalCall.text).toContain('Tema X')
  })

  it('zero ideias válidas: run com 0 ideias e job succeeded', async () => {
    const { u, jobId, data } = await setup()
    const evaluation = {
      ideas: [{ title: 'Só fantasma', archetypes: [1], decision: 'make', why: 'a', angle: 'b', refs: ['x999'] }],
      also_noted: [],
      skipped_repeats: 0,
    }
    await researchDay(fakeDeps({ ai: fakeAI({ structured: structuredFake(evaluation), searchWeb }) }), data)
    expect(await runsOf(u.companyId)).toHaveLength(1)
    expect(await ideasOf(u.companyId)).toHaveLength(0)
    expect((await getJob(jobId)).status).toBe('succeeded')
  })

  it('o texto da avaliação traz ref, fonte e corpo cortado em 600 caracteres', async () => {
    const { data } = await setup()
    const structured = structuredFake()
    const long = 'z'.repeat(2000)
    const tweets = (await import('./fakes.js')).fixtureTweets().map((t) => ({ ...t, text: long }))
    await researchDay(fakeDeps({ trends: fakeTrends({ tweets }), ai: fakeAI({ structured, searchWeb }) }), data)
    const evalCall = structured.mock.calls.map((c: any[]) => c[0]).find((a: any) => a.system.includes('Avaliação'))
    expect(evalCall.text).toContain('x1')
    expect(evalCall.text).toContain('z'.repeat(600))
    expect(evalCall.text).not.toContain('z'.repeat(601))
  })
})
