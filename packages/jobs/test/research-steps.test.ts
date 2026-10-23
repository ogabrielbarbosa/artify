import { afterAll, describe, expect, it, vi } from 'vitest'
import { schema } from '@repo/db'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { RESEARCH_MAX_ITEMS } from '../src/config.js'
import { collectSources } from '../src/research/collect.js'
import { loadResearchContext } from '../src/research/context.js'
import { addDays, saoPauloDate } from '../src/research/dates.js'
import { evaluateResearch } from '../src/research/evaluate.js'
import { planResearch } from '../src/research/plan.js'
import { audienceLines } from '../src/research/business.js'
import type { ResearchContext } from '../src/research/types.js'
import { endTestSql, fakeAI, fakeDeps, fakeReddit, fakeTrends, fixtureRedditPosts, fixtureRepos, fixtureTweets, testSql } from './fakes.js'
import { created, db, insertAccount, newCompany } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

describe('dates', () => {
  it('saoPauloDate usa o dia de SP, não o UTC', () => {
    expect(saoPauloDate(new Date('2026-10-21T01:30:00Z'))).toBe('2026-10-20')
  })
  it('addDays atravessa o mês', () => {
    expect(addDays('2026-10-01', -2)).toBe('2026-09-29')
  })
})

describe('loadResearchContext', () => {
  const TODAY = '2026-10-20'

  async function insertRunWithIdea(companyId: string, runDate: string, title: string) {
    const [run] = await db()
      .insert(schema.researchRun)
      .values({
        companyId,
        runDate,
        plan: {},
        sourceStats: {},
        evaluatedCount: 0,
        model: 'fake',
        origin: 'automation',
      })
      .returning({ id: schema.researchRun.id })
    await db()
      .insert(schema.researchIdea)
      .values({ companyId, runId: run!.id, rank: 1, title, archetypes: [1], decision: 'make', why: 'x', angle: 'y', itemIds: [] })
  }

  it('devolve nicho, contas próprias, tópicos e títulos dos 2 dias anteriores', async () => {
    const u = await newCompany()
    await adminSql`update public.company set niche = 'confeitaria' where id = ${u.companyId}`
    const accountId = await insertAccount(u, { kind: 'own', handle: 'doces' })
    await insertAccount(u, { kind: 'rival', handle: 'rival1' })
    await adminSql`update public.account set display_name = 'Doces da Ana', bio = 'Bolos caseiros', category = 'Padaria' where id = ${accountId}`
    for (let i = 0; i < 32; i++) {
      const [p] = await db()
        .insert(schema.post)
        .values({ companyId: u.companyId, accountId, externalId: `p${i}`, format: 'reel', postedAt: new Date(Date.UTC(2026, 8, 1 + i)) })
        .returning({ id: schema.post.id })
      await db()
        .insert(schema.postAnalysis)
        .values({ companyId: u.companyId, postId: p!.id, model: 'm', topic: `tema ${i}`, topicSummary: `resumo ${i}` })
    }
    await insertRunWithIdea(u.companyId, '2026-10-17', 'ideia de 3 dias atrás')
    await insertRunWithIdea(u.companyId, '2026-10-18', 'ideia de anteontem')
    await insertRunWithIdea(u.companyId, '2026-10-19', 'ideia de ontem')
    await insertRunWithIdea(u.companyId, '2026-10-20', 'ideia de hoje')

    const ctx = (await loadResearchContext(testSql(), u.companyId, TODAY))!
    expect(ctx.niche).toBe('confeitaria')
    expect(ctx.accounts).toEqual([{ platform: 'instagram', displayName: 'Doces da Ana', bio: 'Bolos caseiros', category: 'Padaria' }])
    expect(ctx.topics).toHaveLength(30)
    expect(ctx.topics[0]).toContain('tema 31')
    expect(ctx.recentIdeaTitles.sort()).toEqual(['ideia de anteontem', 'ideia de ontem'])
  })

  it('um post analisado por dois modelos conta uma vez, com a análise mais recente', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u, { kind: 'own', handle: 'doces2' })
    const [p] = await db()
      .insert(schema.post)
      .values({ companyId: u.companyId, accountId, externalId: 'dup', format: 'reel', postedAt: new Date('2026-10-01T00:00:00Z') })
      .returning({ id: schema.post.id })
    await db()
      .insert(schema.postAnalysis)
      .values({ companyId: u.companyId, postId: p!.id, model: 'm1', topic: 'tema velho', topicSummary: 'r', createdAt: new Date('2026-10-02T00:00:00Z') })
    await db()
      .insert(schema.postAnalysis)
      .values({ companyId: u.companyId, postId: p!.id, model: 'm2', topic: 'tema novo', topicSummary: 'r', createdAt: new Date('2026-10-03T00:00:00Z') })
    const ctx = (await loadResearchContext(testSql(), u.companyId, TODAY))!
    expect(ctx.topics).toEqual(['tema novo: r'])
  })

  it('traz o brief de desempenho mais recente de cada rede', async () => {
    const u = await newCompany()
    await adminSql`update public.company set niche = 'confeitaria' where id = ${u.companyId}`
    const brief = (platform: string, body: string, at: string) =>
      adminSql`insert into public.content_brief (company_id, platform, body, origin, created_at)
        values (${u.companyId}, ${platform}::public.platform, ${body}, 'mcp', ${at}::timestamptz)`
    await brief('instagram', 'brief velho', '2026-10-01T00:00:00Z')
    await brief('instagram', 'brief novo', '2026-10-10T00:00:00Z')
    await brief('linkedin', 'brief li', '2026-10-05T00:00:00Z')
    const ctx = (await loadResearchContext(testSql(), u.companyId, TODAY))!
    expect(ctx.briefs).toEqual([
      { platform: 'instagram', body: 'brief novo' },
      { platform: 'linkedin', body: 'brief li' },
    ])
  })

  it('company sem nicho, bio nem tópicos → null', async () => {
    const u = await newCompany()
    await insertAccount(u, { kind: 'own' })
    expect(await loadResearchContext(testSql(), u.companyId, TODAY)).toBeNull()
  })

  it('context includes business profile', async () => {
    const u = await newCompany()
    await adminSql`update public.company set niche = 'ia' where id = ${u.companyId}`
    await adminSql`insert into public.business_profile (company_id, what_you_do, pains) values (${u.companyId}, 'Ensino IA', '{tempo}')`
    const ctx = (await loadResearchContext(testSql(), u.companyId, TODAY))!
    expect(ctx.business?.whatYouDo).toBe('Ensino IA')
    expect(ctx.business?.pains).toEqual(['tempo'])
  })

  it('empty profile when no row', async () => {
    const u = await newCompany()
    await adminSql`update public.company set niche = 'ia' where id = ${u.companyId}`
    expect((await loadResearchContext(testSql(), u.companyId, TODAY))!.business).toBeNull()
    await adminSql`insert into public.business_profile (company_id) values (${u.companyId})`
    expect((await loadResearchContext(testSql(), u.companyId, TODAY))!.business).toBeNull()
  })
})

const ctx: ResearchContext = {
  niche: 'confeitaria',
  accounts: [{ platform: 'instagram', displayName: 'Doces da Ana', bio: 'Bolos caseiros', category: null }],
  topics: ['bolo de pote', 'ganache'],
  recentIdeaTitles: ['ideia antiga'],
  business: null,
}

describe('prompts com o perfil de negócio', () => {
  it('plan and evaluation prompts carry business lines', async () => {
    const withBiz: ResearchContext = {
      ...ctx,
      business: { whatYouDo: null, audience: 'devs', pains: [], desires: [], pillars: [], goals: [], neverDo: ['clickbait'] },
    }
    const planFn = vi.fn(async () => ({ subreddits: [], x_queries: [], web_queries: [], language_note: '' }))
    await planResearch(fakeAI({ structured: planFn as any }), withBiz, '2026-10-20')
    const evalFn = vi.fn(async () => ({ ideas: [], also_noted: [], evaluated_count: 0, skipped_repeats: 0 }))
    await evaluateResearch(fakeAI({ structured: evalFn as any }), withBiz, [])
    for (const fn of [planFn, evalFn]) {
      const text = (fn.mock.calls[0] as any[])[0].text as string
      expect(text).toContain('- Público: devs')
      expect(text).toContain('- Nunca fazer: clickbait')
      expect(text).not.toContain('- O que faz:')
    }
  })

  it('plan and evaluation carry the latest performance brief of each network', async () => {
    const withBrief: ResearchContext = { ...ctx, briefs: [{ platform: 'instagram', body: 'Tutoriais de tela até 30 s rendem 3×.' }] }
    const planFn = vi.fn(async () => ({ subreddits: [], x_queries: [], web_queries: [], language_note: '' }))
    await planResearch(fakeAI({ structured: planFn as any }), withBrief, '2026-10-20')
    const evalFn = vi.fn(async () => ({ ideas: [], also_noted: [], evaluated_count: 0, skipped_repeats: 0 }))
    await evaluateResearch(fakeAI({ structured: evalFn as any }), withBrief, [])
    for (const fn of [planFn, evalFn]) {
      const { text, system } = (fn.mock.calls[0] as any[])[0] as { text: string; system: string }
      expect(text).toContain('O que funciona na conta (brief de desempenho):\n### instagram\nTutoriais de tela até 30 s rendem 3×.')
      expect(system).toContain('"O que funciona na conta"')
    }
  })

  it('plan covers the previous day and asks news queries for it', async () => {
    const planFn = vi.fn(async () => ({ subreddits: [], x_queries: [], web_queries: [], language_note: '' }))
    await planResearch(fakeAI({ structured: planFn as any }), ctx, '2026-10-20')
    const { text, system } = (planFn.mock.calls[0] as any[])[0] as { text: string; system: string }
    expect(text).toContain('Dia coberto pela pesquisa (ontem): 2026-10-19')
    expect(system).toContain('data do dia coberto')
  })

  it('system prompts tell the model to use the business profile instead of deducing', async () => {
    const planFn = vi.fn(async () => ({ subreddits: [], x_queries: [], web_queries: [], language_note: '' }))
    await planResearch(fakeAI({ structured: planFn as any }), ctx, '2026-10-20')
    const evalFn = vi.fn(async () => ({ ideas: [], also_noted: [], evaluated_count: 0, skipped_repeats: 0 }))
    await evaluateResearch(fakeAI({ structured: evalFn as any }), ctx, [])
    const planSystem = (planFn.mock.calls[0] as any[])[0].system as string
    const evalSystem = (evalFn.mock.calls[0] as any[])[0].system as string
    for (const system of [planSystem, evalSystem]) {
      expect(system).toContain('"Negócio da pessoa"')
      expect(system).toContain('(não informado)')
    }
    expect(evalSystem).toContain('"Nunca fazer"')
    expect(evalSystem).toContain('"Objetivo"')
  })
})

describe('planResearch', () => {
  it('envia nicho e tópicos e normaliza os subreddits', async () => {
    const structured = vi.fn(async () => ({
      subreddits: ['r/ChatGPT', 'Some Sub', '', 'ClaudeAI'],
      x_queries: [{ archetype: 1, query: '"I built" bolo' }],
      web_queries: ['confeitaria novidades 2026-10-20'],
      language_note: 'pt e en',
    }))
    const plan = await planResearch(fakeAI({ structured: structured as any }), ctx, '2026-10-20')
    expect(plan.subreddits).toEqual(['chatgpt', 'claudeai'])
    const arg = (structured.mock.calls[0] as any[])[0]
    expect(arg.text).toContain('confeitaria')
    expect(arg.text).toContain('bolo de pote')
    expect(arg.text).toContain('2026-10-20')
    expect(arg.system).toContain('Alguém construiu X')
  })
})

describe('planResearch: limites', () => {
  it('apara, descarta vazios e corta em 14 buscas no X, 3 de notícia e 6 subreddits', async () => {
    const structured = vi.fn(async () => ({
      subreddits: ['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8'],
      x_queries: [
        ...Array.from({ length: 16 }, (_, i) => ({ archetype: 1, query: `  busca ${i}  ` })),
        { archetype: 2, query: '   ' },
      ],
      web_queries: ['  n1 ', '', '   ', 'n2', 'n3', 'n4', 'n5'],
      language_note: '',
    }))
    const plan = await planResearch(fakeAI({ structured: structured as any }), ctx, '2026-10-20')
    expect(plan.subreddits).toEqual(['a1', 'b2', 'c3', 'd4', 'e5', 'f6'])
    expect(plan.x_queries).toHaveLength(14)
    expect(plan.x_queries[0]!.query).toBe('busca 0')
    expect(plan.web_queries).toEqual(['n1', 'n2', 'n3'])
  })
})

const plan = {
  subreddits: ['entrepreneur'],
  x_queries: [
    { archetype: 1, query: '"I built" AI' },
    { archetype: 2, query: '"just dropped" AI' },
  ],
  web_queries: ['novidades hoje', 'lançamentos hoje'],
  language_note: '',
}

const searchWeb = async (q: string) => ({
  summary: `Resumo de ${q}`,
  sources: [{ url: `https://exemplo.com/${encodeURIComponent(q)}`, title: `Título ${q}`, snippet: 'trecho' }],
})

describe('collectSources', () => {
  it('caminho feliz: quatro fontes viram itens com refs e stats', async () => {
    const trends = fakeTrends()
    const deps = fakeDeps({ trends, reddit: fakeReddit(), ai: fakeAI({ searchWeb }) })
    const { items, stats } = await collectSources(deps, plan, '2026-10-20')

    const nTweets = fixtureTweets().length
    const nReddit = fixtureRedditPosts().length
    expect(stats).toEqual({
      x: { count: nTweets },
      reddit: { count: nReddit },
      web: { count: 2 },
      github: { count: fixtureRepos().length },
    })
    expect(items.filter((i) => i.source === 'x').map((i) => i.ref)).toEqual(
      Array.from({ length: nTweets }, (_, i) => `x${i + 1}`),
    )
    expect(items.find((i) => i.ref === 'r1')).toMatchObject({ source: 'reddit', author: null })
    expect(items.find((i) => i.ref === 'w1')).toMatchObject({ source: 'web', metrics: {}, body: 'trecho' })
    const g1 = items.find((i) => i.ref === 'g1')!
    expect(g1.metrics).toHaveProperty('stars_today')
    expect(g1.title).toContain('/')
    expect(trends.calls.searchTweets[0]).toMatchObject({
      queries: ['"I built" AI', '"just dropped" AI'],
      since: '2026-10-19',
      until: '2026-10-20',
      perQuery: 30,
    })
  })

  it('uma fonte falha: erro na stats e as outras vêm', async () => {
    const deps = fakeDeps({ trends: fakeTrends({ failTweets: true }), ai: fakeAI({ searchWeb }) })
    const { items, stats } = await collectSources(deps, plan, '2026-10-20')
    expect(stats.x).toEqual({ count: 0, error: 'fakeTrends: tweets falharam' })
    expect(stats.reddit.count).toBeGreaterThan(0)
    expect(items.some((i) => i.source === 'x')).toBe(false)
    expect(items.some((i) => i.source === 'reddit')).toBe(true)
  })

  it('zero subreddits válidos: Reddit não é chamado', async () => {
    const fetchTop = vi.fn(async () => [])
    const deps = fakeDeps({ reddit: { fetchTop }, ai: fakeAI({ searchWeb }) })
    const { stats } = await collectSources(deps, { ...plan, subreddits: [] }, '2026-10-20')
    expect(fetchTop).not.toHaveBeenCalled()
    expect(stats.reddit).toEqual({ count: 0, error: 'no_subreddits' })
  })

  it('sem buscas no X: pula com no_queries', async () => {
    const trends = fakeTrends()
    const { stats } = await collectSources(fakeDeps({ trends, ai: fakeAI({ searchWeb }) }), { ...plan, x_queries: [] }, '2026-10-20')
    expect(trends.calls.searchTweets).toHaveLength(0)
    expect(stats.x).toEqual({ count: 0, error: 'no_queries' })
  })

  it('web: busca que lança é pulada, urls repetidas entram uma vez, erro só se todas falharem', async () => {
    const same = async (q: string) => {
      if (q === 'novidades hoje') throw new Error('boom')
      return { summary: 's', sources: [{ url: 'https://a.com/1', title: 't', snippet: null }] }
    }
    const one = await collectSources(fakeDeps({ ai: fakeAI({ searchWeb: same }) }), plan, '2026-10-20')
    expect(one.stats.web).toEqual({ count: 1 })
    expect(one.items.find((i) => i.source === 'web')!.body).toBe('s')

    const all = await collectSources(
      fakeDeps({ ai: fakeAI({ searchWeb: async () => { throw new Error('boom') } }) }),
      plan,
      '2026-10-20',
    )
    expect(all.stats.web).toEqual({ count: 0, error: 'boom' })
  })

  it('descarta itens cuja url não é http(s): javascript:, relativa, lixo', async () => {
    const base = fixtureTweets()[0]!
    const tweets = [
      { ...base, externalId: 'ok', url: 'https://x.com/a/status/1', likes: 5 },
      { ...base, externalId: 'js', url: 'javascript:alert(1)', likes: 900 },
      { ...base, externalId: 'rel', url: '/a/status/2', likes: 800 },
    ]
    const redditPost = { ...fixtureRedditPosts()[0]!, url: 'javascript:void(0)' }
    const searchWebBad = async () => ({
      summary: 's',
      sources: [
        { url: 'javascript:alert(2)', title: 'ruim', snippet: null },
        { url: '/relativa', title: 'ruim', snippet: null },
        { url: 'http://boa.com/n', title: 'boa', snippet: null },
      ],
    })
    const deps = fakeDeps({
      trends: fakeTrends({ tweets }),
      reddit: { fetchTop: async () => [redditPost, ...fixtureRedditPosts().slice(1)] },
      ai: fakeAI({ searchWeb: searchWebBad }),
    })
    const { items } = await collectSources(deps, plan, '2026-10-20')
    expect(items.filter((i) => i.source === 'x').map((i) => i.url)).toEqual(['https://x.com/a/status/1'])
    expect(items.filter((i) => i.source === 'x').map((i) => i.ref)).toEqual(['x1'])
    expect(items.filter((i) => i.source === 'web').map((i) => i.url)).toEqual(['http://boa.com/n'])
    expect(items.some((i) => i.url === redditPost.url)).toBe(false)
    expect(items.every((i) => /^https?:\/\//.test(i.url))).toBe(true)
  })

  it('corte por fonte: 150 tweets → 120, os de maior engajamento', async () => {
    const tweets = Array.from({ length: 150 }, (_, i) => ({
      ...fixtureTweets()[0]!,
      externalId: `t${i}`,
      url: `https://x.com/a/status/${i}`,
      likes: i,
      retweets: 0,
      bookmarks: 0,
    }))
    const deps = fakeDeps({ trends: fakeTrends({ tweets }), ai: fakeAI({ searchWeb }) })
    const { items, stats } = await collectSources(deps, plan, '2026-10-20')
    const xs = items.filter((i) => i.source === 'x')
    expect(xs).toHaveLength(RESEARCH_MAX_ITEMS.x)
    expect(stats.x.count).toBe(120)
    expect(xs[0]!.metrics.likes).toBe(149)
    expect(Math.min(...xs.map((i) => i.metrics.likes!))).toBe(30)
  })
})

// E — perguntas do público na pesquisa do dia
describe('perguntas do público', () => {
  it('loadResearchContext traz até 10 abertas, sem elogio, dos últimos 30 dias, por menções e curtidas', async () => {
    const u = await newCompany()
    await adminSql`update public.company set niche = 'ia' where id = ${u.companyId}`
    const q = (text: string, o: { kind?: string; status?: string; mentions?: number; likes?: number; days?: number } = {}) => adminSql`
      insert into audience_question (company_id, platform, text, kind, mentions, likes, first_seen, last_seen, status)
      values (${u.companyId}, 'instagram', ${text}, ${o.kind ?? 'question'}, ${o.mentions ?? 1}, ${o.likes ?? 0},
        now() - make_interval(days => ${o.days ?? 1}), now() - make_interval(days => ${o.days ?? 1}), ${o.status ?? 'open'})`
    for (let i = 1; i <= 12; i++) await q(`Pergunta ${i}`, { mentions: i, likes: i === 5 ? 99 : 0 })
    await q('Pergunta empatada', { mentions: 5, likes: 0 })
    await q('Elogio', { kind: 'praise', mentions: 50 })
    await q('Descartada', { status: 'dismissed', mentions: 50 })
    await q('Antiga', { mentions: 50, days: 31 })
    const ctx = (await loadResearchContext(testSql(), u.companyId, '2026-10-20'))!
    expect(ctx.audienceQuestions!.map((x) => x.text)).toEqual([
      'Pergunta 12', 'Pergunta 11', 'Pergunta 10', 'Pergunta 9', 'Pergunta 8', 'Pergunta 7', 'Pergunta 6',
      'Pergunta 5', 'Pergunta empatada', 'Pergunta 4',
    ])
    expect(ctx.audienceQuestions![0]).toEqual({ text: 'Pergunta 12', kind: 'question', mentions: 12 })
  })

  it('audienceLines e o bloco nos dois prompts', async () => {
    expect(audienceLines([])).toBe('Perguntas do seu público: (sem comentários lidos)')
    expect(audienceLines(undefined)).toBe('Perguntas do seu público: (sem comentários lidos)')
    const lines = audienceLines([
      { text: 'Como conectar no WhatsApp?', kind: 'question', mentions: 12 },
      { text: 'Faz um vídeo sobre MCP', kind: 'request', mentions: 3 },
      { text: 'Não funciona no grátis', kind: 'objection', mentions: 1 },
    ])
    expect(lines).toBe(
      'Perguntas do seu público (comentários dos últimos 30 dias):\n- [pergunta] Como conectar no WhatsApp? (12 menções)\n- [pedido] Faz um vídeo sobre MCP (3 menções)\n- [objeção] Não funciona no grátis (1 menção)',
    )
    const withQ: ResearchContext = { ...ctx, audienceQuestions: [{ text: 'Como conectar no WhatsApp?', kind: 'question', mentions: 12 }] }
    const planFn = vi.fn(async () => ({ subreddits: [], x_queries: [], web_queries: [], language_note: '' }))
    await planResearch(fakeAI({ structured: planFn as any }), withQ, '2026-10-20')
    const evalFn = vi.fn(async () => ({ ideas: [], also_noted: [], evaluated_count: 0, skipped_repeats: 0 }))
    await evaluateResearch(fakeAI({ structured: evalFn as any }), withQ, [])
    for (const fn of [planFn, evalFn]) {
      expect(((fn.mock.calls[0] as any[])[0].text as string)).toContain('- [pergunta] Como conectar no WhatsApp? (12 menções)')
    }
    expect(((planFn.mock.calls[0] as any[])[0].system as string)).toContain('pelo menos 2 das buscas do X e 1 de notícia')
    expect(((evalFn.mock.calls[0] as any[])[0].system as string)).toContain('pergunta do público com 3+ menções')
  })
})
