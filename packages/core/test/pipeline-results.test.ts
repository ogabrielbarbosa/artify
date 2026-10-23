import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers, makePlatformAdmin } from '@repo/db/testing'
import {
  ActionError,
  getPipelineResults,
  summarizeResults,
  type ActionDeps,
  type JobsPort,
  type RequestContext,
  type ResultRow,
} from '../src/index.js'
import { baseline, card, insertPost, ownAccount, researchIdea } from './results-fixtures.js'

type U = { userId: string; companyId: string }

let sql: Sql
let deps: ActionDeps
const created: string[] = []
let a: U
let b: U

const noJobs = new Proxy({} as JobsPort, { get: () => () => Promise.reject(new Error('não enfileira')) })

const ctxOf = (u: U, over: Partial<RequestContext> = {}): RequestContext => ({
  userId: u.userId,
  companyId: u.companyId,
  isPlatformAdmin: false,
  actingAsAdmin: false,
  origin: 'mcp',
  originDetail: 'Claude',
  ...over,
})

const row = (over: Partial<ResultRow>): ResultRow => ({
  card_id: crypto.randomUUID(),
  title: 'c',
  source_type: 'free',
  format: 'reel',
  parent_card_id: null,
  archetypes: null,
  linked: true,
  maturing: false,
  outlier_score: 1,
  ...over,
})

describe('summarizeResults', () => {
  it('partição dos totais, grupos e arquétipo duplo', () => {
    const rows = [
      row({ source_type: 'research', archetypes: [1, 5], outlier_score: 3, title: 'top' }),
      row({ source_type: 'research', archetypes: [1], outlier_score: 2 }),
      row({ source_type: 'rival', outlier_score: 1 }),
      row({ source_type: 'reference', outlier_score: 0.5, parent_card_id: crypto.randomUUID() }),
      row({ linked: false, outlier_score: null }),
      row({ maturing: true, outlier_score: null }),
      row({ outlier_score: null }),
    ]
    const s = summarizeResults(rows)
    expect(s.totals).toEqual({ published: 7, unlinked: 1, maturing: 1, unmeasured: 1, measured: 4 })
    expect(s.by_source.map((g) => [g.key, g.label, g.n])).toEqual([
      ['research', 'Pesquisa do dia', 2],
      ['inspiration', 'Inspiração', 2],
    ])
    const research = s.by_source[0]!
    expect(research).toMatchObject({ median_outlier: 2.5, hits: 2, hit_rate: 1, small: true })
    expect(research.best).toMatchObject({ title: 'top', outlier_score: 3 })
    expect(s.by_archetype.map((g) => [g.key, g.n])).toEqual([
      ['5', 1],
      ['1', 2],
    ])
    expect(s.by_archetype.find((g) => g.key === '5')!.label).toBe('X vs Y')
    expect(s.by_lineage.map((g) => [g.key, g.label, g.n])).toEqual([
      ['original', 'Original', 3],
      ['variation', 'Variação', 1],
    ])
    expect(s.by_format).toMatchObject([{ key: 'reel', label: 'Reel', n: 4, small: false }])
  })
})

describe('summarizeResults: amostra pequena', () => {
  it('grupo com menos de 3 cards vai depois dos outros, mesmo com mediana maior', () => {
    const rows = [
      row({ source_type: 'research', outlier_score: 6 }),
      ...[1, 1.2, 1.5].map((o) => row({ source_type: 'free', outlier_score: o })),
    ]
    expect(summarizeResults(rows).by_source.map((g) => g.key)).toEqual(['free', 'research'])
  })
})

describe('getPipelineResults', () => {
  beforeAll(async () => {
    sql = createSql(databaseUrl)
    deps = { sql, jobs: noJobs }
    a = await createTestUser({ companyName: 'Resultados A' })
    b = await createTestUser({ companyName: 'Resultados B' })
    created.push(a.userId, b.userId)

    const ig = await ownAccount(a.companyId, 'instagram')
    await baseline(a.companyId, ig)
    const ideaId = await researchIdea(a.companyId, [1, 5])
    await card(a.companyId, { title: 'medido', sourceType: 'research', researchIdeaId: ideaId, publishedPostId: await insertPost(a.companyId, ig, 'instagram', 20, 3000) })
    await card(a.companyId, { title: 'medindo', publishedPostId: await insertPost(a.companyId, ig, 'instagram', 5, 2000) })
    await card(a.companyId, { title: 'antigo', publishedPostId: await insertPost(a.companyId, ig, 'instagram', 120, 2000) })
    await card(a.companyId, { title: 'sem post' })
    await card(a.companyId, { title: 'pronto', status: 'ready' })

    const li = await ownAccount(a.companyId, 'linkedin')
    await card(a.companyId, { title: 'li sem base', platform: 'linkedin', publishedPostId: await insertPost(a.companyId, li, 'linkedin', 30, 50) })

    const igB = await ownAccount(b.companyId, 'instagram')
    await baseline(b.companyId, igB)
    await card(b.companyId, { title: 'do B', publishedPostId: await insertPost(b.companyId, igB, 'instagram', 20, 9000) })
  })

  afterAll(async () => {
    await deleteTestUsers(created)
    await sql.end()
    await adminSql.end()
  })

  it('janela padrão de 90 dias: medido, medindo, sem post e sem multiplicador', async () => {
    const r = await getPipelineResults(deps, ctxOf(a))
    expect(r.period_days).toBe(90)
    expect(r.platform).toBeNull()
    expect(r.totals).toEqual({ published: 4, unlinked: 1, maturing: 1, unmeasured: 1, measured: 1 })
    expect(r.by_source).toMatchObject([{ key: 'research', n: 1, hits: 1 }])
    expect(r.by_archetype.map((g) => g.key).sort()).toEqual(['1', '5'])
    expect(r.by_source[0]!.best!.title).toBe('medido')
  })

  it('platform e period_days', async () => {
    const ig = await getPipelineResults(deps, ctxOf(a), { platform: 'instagram' })
    expect(ig.platform).toBe('instagram')
    expect(ig.totals.published).toBe(3)
    const long = await getPipelineResults(deps, ctxOf(a), { periodDays: 180 })
    expect(long.totals.measured).toBe(2)
  })

  it('isolamento: o superadmin numa company não vê os cards de outra', async () => {
    const onlyB = await getPipelineResults(deps, ctxOf(b))
    expect(onlyB.totals).toMatchObject({ published: 1, measured: 1 })
    await makePlatformAdmin(b.userId)
    const adminInA = await getPipelineResults(deps, ctxOf(b, { companyId: a.companyId, isPlatformAdmin: true, actingAsAdmin: true }))
    expect(adminInA.totals.published).toBe(4)
    expect(adminInA.by_source.flatMap((g) => (g.best ? [g.best.title] : []))).not.toContain('do B')
  })

  it('period_days fora de 7–365 é invalid_body', async () => {
    for (const periodDays of [6, 366]) {
      const err = await getPipelineResults(deps, ctxOf(a), { periodDays }).catch((e) => e)
      expect(err).toBeInstanceOf(ActionError)
      expect((err as ActionError).code).toBe('invalid_body')
    }
  })
})
