import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { makeCaller, type U } from './helpers.js'

// Biblioteca de hooks (search_hooks) e brief de desempenho (save/get_content_brief).

let sql: Sql
let u: U
let other: U
const unit = (i: number) => `[${Array.from({ length: 1536 }, (_, k) => (k === i ? 1 : 0)).join(',')}]`
let target: { id: string; spoken_hook: string }
// A biblioteca é global e outros pacotes testam em paralelo: a busca semântica usa linhas próprias.
const MARK = `hook-teste-core-${Date.now()}`
const created: string[] = []

beforeAll(async () => {
  sql = createSql(databaseUrl)
  u = await createTestUser({ companyName: 'Hooks' })
  other = await createTestUser({ companyName: 'Hooks Outra' })
  const [t] = await adminSql<{ id: string; spoken_hook: string }[]>`
    insert into public.hook_library (source, spoken_hook, framework, hook_structure, embedding)
    values ('noe', ${`${MARK} alvo`}, 'Vou te ensinar X', 'Educational', ${unit(0)}::extensions.vector)
    returning id, spoken_hook`
  target = t!
  await adminSql`
    insert into public.hook_library (source, spoken_hook, hook_structure, embedding)
    values ('noe', ${`${MARK} b`}, 'Question', ${unit(1)}::extensions.vector),
           ('noe', ${`${MARK} c`}, 'Question', ${unit(1)}::extensions.vector)`
})

afterAll(async () => {
  await adminSql`delete from public.hook_library where spoken_hook like ${`${MARK}%`}`
  await deleteTestUsers([u.userId, other.userId, ...created])
  await sql.end()
  await adminSql.end()
})

describe('search_hooks', () => {
  it('sem query: os hooks mais vistos da estrutura pedida, com modelo e fonte', async () => {
    const res = await makeCaller(sql)('search_hooks', { structure: 'Contrarian', limit: 5 }, u)
    expect(res.isError).toBeUndefined()
    const hooks = (res.structuredContent as any).hooks as any[]
    expect(hooks).toHaveLength(5)
    expect(hooks.every((h) => h.hook_structure === 'Contrarian')).toBe(true)
    const views = hooks.map((h) => h.views ?? -1)
    expect(views).toEqual([...views].sort((x, y) => y - x))
    expect(res.content[0].text).toContain('Modelo:')
  })

  it('com query e Gemini: busca semântica, o mais parecido primeiro', async () => {
    const call = makeCaller(sql, undefined, { embed: async () => JSON.parse(unit(0)) })
    const res = await call('search_hooks', { query: 'como aprender a programar', limit: 3 }, u)
    const hooks = (res.structuredContent as any).hooks as any[]
    expect(hooks[0]).toMatchObject({ id: target.id, spoken_hook: target.spoken_hook })
    expect(hooks[0].similarity).toBeCloseTo(1)
    expect((res.structuredContent as any).semantic).toBe(true)
  })

  it('com query sem Gemini: cai para os mais vistos e avisa', async () => {
    const res = await makeCaller(sql)('search_hooks', { query: 'qualquer coisa', limit: 2 }, u)
    expect(res.isError).toBeUndefined()
    expect((res.structuredContent as any).semantic).toBe(false)
    expect(res.content[0].text).toMatch(/sem busca por significado/)
  })
})

describe('content brief', () => {
  it('salva versões, devolve a mais recente por rede e não vaza para outra company', async () => {
    const call = makeCaller(sql)
    await call('save_content_brief', { platform: 'instagram', body: 'v1: tutoriais rendem', period_days: 90 }, u)
    await call('save_content_brief', { platform: 'instagram', body: 'v2: tutoriais de tela até 30 s rendem 3×' }, u)
    await call('save_content_brief', { platform: 'linkedin', body: 'li: posts de história' }, u)
    const all = await call('get_content_brief', {}, u)
    const briefs = (all.structuredContent as any).briefs as any[]
    expect(briefs.map((b) => [b.platform, b.body])).toEqual([
      ['instagram', 'v2: tutoriais de tela até 30 s rendem 3×'],
      ['linkedin', 'li: posts de história'],
    ])
    const ig = await call('get_content_brief', { platform: 'instagram' }, u)
    expect((ig.structuredContent as any).briefs).toHaveLength(1)
    const [row] = await adminSql`select origin, origin_detail from public.content_brief where company_id = ${u.companyId} order by created_at desc limit 1`
    expect(row).toMatchObject({ origin: 'mcp', origin_detail: 'Claude' })

    const none = await call('get_content_brief', {}, other)
    expect((none.structuredContent as any).briefs).toEqual([])
    expect(none.content[0].text).toMatch(/analisar_meu_conteudo/)
  })

  it('get_content_brief diz se o brief é automático ou da conversa', async () => {
    const x = await createTestUser({ companyName: `Brief auto ${Date.now()}` })
    created.push(x.userId)
    await adminSql`
      insert into public.content_brief (company_id, platform, body, origin, origin_detail, created_at)
      values (${x.companyId}, 'instagram', 'auto', 'automation', 'weekly_brief', '2026-10-26T08:00:00-03:00'),
             (${x.companyId}, 'linkedin', 'manual', 'mcp', 'weekly_brief', '2026-10-22T10:00:00-03:00')`
    const res = await makeCaller(sql)('get_content_brief', {}, x)
    const briefs = (res.structuredContent as any).briefs as any[]
    expect(briefs.map((b) => [b.platform, b.automatic])).toEqual([
      ['instagram', true],
      ['linkedin', false],
    ])
    expect(res.content[0].text).toContain('(automático, de segunda 26/10)')
    expect(res.content[0].text).toContain('(guardado na conversa em 22/10)')
  })

  it('get_workspace diz quais redes têm brief', async () => {
    const res = await makeCaller(sql)('get_workspace', {}, u)
    expect((res.structuredContent as any).content_briefs).toEqual([
      expect.objectContaining({ platform: 'instagram' }),
      expect.objectContaining({ platform: 'linkedin' }),
    ])
  })
})
