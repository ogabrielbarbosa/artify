import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { loadBriefPosts } from '../src/brief/eligible.js'
import type { WeeklyBriefDraft } from '../src/brief/draft.js'
import { weeklyBrief, weeklyBriefCompany } from '../src/handlers/weekly-brief.js'
import { endTestSql, FIXED_NOW, fakeAI, fakeDeps, testSql } from './fakes.js'
import { created, insertAccount, newCompany } from './helpers.js'

const DAY = 86_400_000
const daysAgo = (n: number) => new Date(FIXED_NOW.getTime() - n * DAY)

const DRAFT: WeeklyBriefDraft = {
  hooks: 'Choque',
  visual_format: 'Selfie',
  duration: '16–30 s',
  topics: 'agentes',
  avoid: 'listas',
  hook_templates: [{ template: 'Vou te ensinar a [X]', ref: 'p1' }],
  recommendations: [{ text: 'Mais choque', refs: ['p1'] }],
  caveat: null,
}

type Seen = { system?: string; text: string }
function draftAI(seen: Seen[] = []) {
  return fakeAI({
    structured: (async (a: Seen) => {
      seen.push(a)
      return DRAFT
    }) as never,
  })
}

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

type U = { userId: string; companyId: string }

/**
 * 5 posts de base (120+ dias, fora da janela) para o outlier existir e `n` posts em
 * `startDaysAgo`, `startDaysAgo+1`, …, com análise (`analysis: null` = sem análise, pendente).
 */
async function seedPosts(
  u: U,
  accountId: string,
  platform: 'instagram' | 'linkedin',
  n: number,
  o: { startDaysAgo?: number; analysis?: { model?: string; hook_structure?: string } | null; base?: boolean } = {},
): Promise<string[]> {
  const format = platform === 'linkedin' ? 'text' : 'reel'
  const metric = (v: number) =>
    platform === 'linkedin' ? { views: null, likes: v, comments: 0, shares: 0 } : { views: v, likes: 1, comments: 0, shares: 0 }
  if (o.base !== false) {
    for (let i = 0; i < 5; i++) {
      const m = metric(100)
      await adminSql`
        insert into public.post (company_id, account_id, platform, external_id, format, posted_at, views, likes, comments, shares, analysis_status)
        values (${u.companyId}, ${accountId}, ${platform}, ${randomUUID()}, ${format}, ${daysAgo(130 + i)}, ${m.views}, ${m.likes}, 0, 0, 'done')`
    }
  }
  const ids: string[] = []
  for (let i = 0; i < n; i++) {
    const m = metric(100 * (1 + (i % 4)))
    const [p] = await adminSql<{ id: string }[]>`
      insert into public.post (company_id, account_id, platform, external_id, format, posted_at, views, likes, comments, shares, analysis_status, url)
      values (${u.companyId}, ${accountId}, ${platform}, ${randomUUID()}, ${format}, ${daysAgo((o.startDaysAgo ?? 20) + i)},
        ${m.views}, ${m.likes}, 0, 0, ${o.analysis === null ? 'pending' : 'done'}, ${`https://x.test/${i}`})
      returning id`
    ids.push(p!.id)
    if (o.analysis !== null) {
      await adminSql`
        insert into public.post_analysis (company_id, post_id, model, hook_structure, topic, spoken_hook)
        values (${u.companyId}, ${p!.id}, ${o.analysis?.model ?? 'm1'}, ${o.analysis?.hook_structure ?? (i % 2 ? 'Choque' : 'Pergunta')}, 'agentes', ${`hook ${i}`})`
    }
  }
  return ids
}

async function companyWith(n: number, platform: 'instagram' | 'linkedin' = 'instagram') {
  const u = await newCompany()
  const acc = await insertAccount(u, { platform, handle: `h${randomUUID().slice(0, 8)}` })
  const ids = await seedPosts(u, acc, platform, n)
  return { u, acc, ids }
}

const briefsOf = (companyId: string) =>
  adminSql<{ platform: string; origin: string; origin_detail: string | null; created_by: string | null; period_days: number; input_fingerprint: string | null; body: string }[]>`
    select platform, origin, origin_detail, created_by, period_days, input_fingerprint, body
    from public.content_brief where company_id = ${companyId} order by created_at`

describe('weeklyBrief (cron)', () => {
  it('enfileira só company com ≥ 8 posts próprios elegíveis numa rede', async () => {
    const good = await companyWith(8)
    const seven = await companyWith(7)

    const rival = await newCompany()
    await seedPosts(rival, await insertAccount(rival, { kind: 'rival', handle: 'rivalzz' }), 'instagram', 8)

    const recent = await newCompany()
    await seedPosts(recent, await insertAccount(recent, { handle: 'recente' }), 'instagram', 8, { startDaysAgo: 1 })

    const noAnalysis = await newCompany()
    await seedPosts(noAnalysis, await insertAccount(noAnalysis, { handle: 'semanalise' }), 'instagram', 8, { analysis: null })

    const paused = await newCompany()
    await seedPosts(paused, await insertAccount(paused, { handle: 'pausada', status: 'paused' }), 'instagram', 8)

    const deps = fakeDeps()
    await weeklyBrief(deps)
    const ids = deps.enqueued.filter((e) => e.queue === 'weekly_brief_company').map((e) => e.data.companyId)
    // Banco compartilhado: só afirmações sobre as próprias companies.
    expect(ids).toContain(good.u.companyId)
    for (const c of [seven, { u: rival }, { u: recent }, { u: noAnalysis }, { u: paused }]) expect(ids).not.toContain(c.u.companyId)
  })
})

describe('loadBriefPosts', () => {
  it('post com duas análises conta uma vez, com a mais recente; posts recentes vão para maturingCount', async () => {
    const { u, acc, ids } = await companyWith(8)
    await seedPosts(u, acc, 'instagram', 2, { startDaysAgo: 3, base: false })
    await adminSql`
      insert into public.post_analysis (company_id, post_id, model, hook_structure, topic, created_at)
      values (${u.companyId}, ${ids[0]!}, 'm2', 'Lista', 'agentes', now() + interval '1 minute')`
    const input = await loadBriefPosts(testSql(), u.companyId, 'instagram', FIXED_NOW)
    expect(input.posts).toHaveLength(8)
    expect(input.maturingCount).toBe(2)
    const p = input.posts.find((x) => x.postId === ids[0])!
    expect(p).toMatchObject({ model: 'm2', hookStructure: 'Lista' })
    expect(p.outlierScore).toBeGreaterThan(0)
  })
})

describe('weeklyBriefCompany', () => {
  it('grava uma linha por rede elegível, com origem automática e fingerprint', async () => {
    const u = await newCompany()
    await seedPosts(u, await insertAccount(u, { handle: `ig${randomUUID().slice(0, 6)}` }), 'instagram', 8)
    await seedPosts(u, await insertAccount(u, { platform: 'linkedin', handle: `li${randomUUID().slice(0, 6)}` }), 'linkedin', 8)
    await adminSql`insert into public.business_profile (company_id, what_you_do) values (${u.companyId}, 'Ensino IA para criadores')`
    const seen: Seen[] = []
    await weeklyBriefCompany(fakeDeps({ ai: draftAI(seen) }), { companyId: u.companyId })

    const rows = await briefsOf(u.companyId)
    expect(rows.map((r) => r.platform).sort()).toEqual(['instagram', 'linkedin'])
    for (const r of rows) {
      expect(r).toMatchObject({ origin: 'automation', origin_detail: 'weekly_brief', created_by: null, period_days: 90 })
      expect(r.input_fingerprint).toMatch(/^[0-9a-f]{64}$/)
    }
    expect(rows.find((r) => r.platform === 'linkedin')!.body).toContain('de engajamento')
    expect(seen).toHaveLength(2)
    expect(seen[0]!.text).toContain('O que faz: Ensino IA para criadores')
    expect(seen[0]!.text).toContain('Dimensão hook_structure:')
  })

  it('rede com menos de 8 não grava', async () => {
    const { u } = await companyWith(7)
    await weeklyBriefCompany(fakeDeps({ ai: draftAI() }), { companyId: u.companyId })
    expect(await briefsOf(u.companyId)).toHaveLength(0)
  })

  it('segunda rodada sem mudança não grava; métrica que muda grava de novo', async () => {
    const { u, ids } = await companyWith(8)
    const deps = fakeDeps({ ai: draftAI() })
    await weeklyBriefCompany(deps, { companyId: u.companyId })
    await weeklyBriefCompany(deps, { companyId: u.companyId })
    expect(await briefsOf(u.companyId)).toHaveLength(1)
    await adminSql`update public.post set views = 5000 where id = ${ids[3]!}`
    await weeklyBriefCompany(deps, { companyId: u.companyId })
    expect(await briefsOf(u.companyId)).toHaveLength(2)
  })

  it('brief manual de 3 dias impede; de 8 dias não', async () => {
    const recent = await companyWith(8)
    await adminSql`
      insert into public.content_brief (company_id, platform, body, origin, created_at)
      values (${recent.u.companyId}, 'instagram', 'manual', 'mcp', ${daysAgo(3)})`
    await weeklyBriefCompany(fakeDeps({ ai: draftAI() }), { companyId: recent.u.companyId })
    expect(await briefsOf(recent.u.companyId)).toHaveLength(1)

    const old = await companyWith(8)
    await adminSql`
      insert into public.content_brief (company_id, platform, body, origin, created_at)
      values (${old.u.companyId}, 'instagram', 'manual', 'mcp', ${daysAgo(8)})`
    await weeklyBriefCompany(fakeDeps({ ai: draftAI() }), { companyId: old.u.companyId })
    const rows = await briefsOf(old.u.companyId)
    expect(rows).toHaveLength(2)
    expect(rows[1]!.origin).toBe('automation')
  })

  it('erro do Gemini lança e nada é gravado', async () => {
    const { u } = await companyWith(8)
    await expect(weeklyBriefCompany(fakeDeps(), { companyId: u.companyId })).rejects.toThrow()
    expect(await briefsOf(u.companyId)).toHaveLength(0)
  })
})
