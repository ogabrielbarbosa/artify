import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers, creatorFor } from '@repo/db/testing'
import {
  ActionError,
  deletePosts,
  reanalyzePosts,
  searchPosts,
  type ActionDeps,
  type AiPort,
  type JobsPort,
  type RequestContext,
} from '../src/index.js'

type U = { userId: string; companyId: string }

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

type ReanalyzeCall = Parameters<JobsPort['enqueueReanalyze']>[0]

/** Só `enqueueReanalyze` responde; as outras filas não são usadas por estas ações. */
function fakeDeps(ai?: AiPort) {
  const calls: ReanalyzeCall[] = []
  const jobs = new Proxy({} as JobsPort, {
    get: (_t, method) =>
      method === 'enqueueReanalyze'
        ? async (a: ReanalyzeCall) => {
            calls.push(a)
            return { jobId: randomUUID() }
          }
        : () => Promise.reject(new Error(`${String(method)} não devia ser chamado`)),
  })
  const deps: ActionDeps = ai ? { sql, jobs, ai } : { sql, jobs }
  return { deps, calls }
}

async function insertAccount(u: U, kind: 'own' | 'rival' | 'reference'): Promise<string> {
  const [acc] = await adminSql<{ id: string }[]>`
    insert into public.account (company_id, creator_id, kind, handle, origin)
    values (${u.companyId}, ${await creatorFor(u.companyId, kind)}, ${kind}, ${`${kind}-${randomUUID().slice(0, 8)}`}, 'web')
    returning id
  `
  return acc!.id
}

async function insertPost(u: U, accountId: string): Promise<string> {
  const [post] = await adminSql<{ id: string }[]>`
    insert into public.post (company_id, account_id, external_id, format, analysis_status)
    values (${u.companyId}, ${accountId}, ${randomUUID()}, 'reel', 'done')
    returning id
  `
  return post!.id
}

/** Vetor de 1536 dimensões com 1 em `i` (os vetores-base são ortogonais entre si). */
const basis = (i: number, w = 1) => Array.from({ length: 1536 }, (_, j) => (j === i ? w : 0))
const vec = (v: number[]) => `[${v.join(',')}]`

async function insertAnalysis(u: U, postId: string, embedding: number[], model = 'fake-model') {
  await adminSql`
    insert into public.post_analysis (company_id, post_id, model, embedding)
    values (${u.companyId}, ${postId}, ${model}, ${vec(embedding)}::extensions.vector)
  `
}

async function expectActionError(p: Promise<unknown>, code: ActionError['code']) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  )
  expect(err).toBeInstanceOf(ActionError)
  expect((err as ActionError).code).toBe(code)
}

const postExists = async (id: string) => (await adminSql`select 1 from public.post where id = ${id}`).length === 1

describe('deletePosts', () => {
  it('deletePosts apaga só posts da company do ctx e devolve a contagem', async () => {
    const a = await user()
    const b = await user()
    const accA = await insertAccount(a, 'own')
    const accB = await insertAccount(b, 'own')
    const p1 = await insertPost(a, accA)
    const p2 = await insertPost(a, accA)
    const keep = await insertPost(a, accA)
    const other = await insertPost(b, accB)
    await insertAnalysis(a, p1, basis(0))
    const { deps } = fakeDeps()

    const res = await deletePosts(deps, ctxOf(a), [p1, p2, other, 'nao-e-uuid', randomUUID()])

    expect(res).toEqual({ deleted: 2 })
    expect(await postExists(p1)).toBe(false)
    expect(await postExists(p2)).toBe(false)
    expect(await postExists(keep)).toBe(true)
    expect(await postExists(other)).toBe(true)
    expect(await adminSql`select 1 from public.post_analysis where post_id = ${p1}`).toHaveLength(0)
  })

  it('0 ou mais de 50 ids → invalid_body', async () => {
    const a = await user()
    const { deps } = fakeDeps()
    await expectActionError(deletePosts(deps, ctxOf(a), []), 'invalid_body')
    const many = Array.from({ length: 51 }, () => randomUUID())
    await expectActionError(deletePosts(deps, ctxOf(a), many), 'invalid_body')
  })
})

describe('reanalyzePosts', () => {
  it('reanalyzePosts marca pending e chama enqueueReanalyze com origin do ctx', async () => {
    const a = await user()
    const acc = await insertAccount(a, 'rival')
    const p1 = await insertPost(a, acc)
    const p2 = await insertPost(a, acc)
    const { deps, calls } = fakeDeps()

    // Ids repetidos viram um job só.
    const res = await reanalyzePosts(deps, ctxOf(a, 'mcp', 'ChatGPT'), [p1, p2, p1])

    expect(res.jobIds).toHaveLength(2)
    expect(calls).toEqual([
      { companyId: a.companyId, postId: p1, origin: 'mcp', originDetail: 'ChatGPT', createdBy: a.userId },
      { companyId: a.companyId, postId: p2, origin: 'mcp', originDetail: 'ChatGPT', createdBy: a.userId },
    ])
  })

  it('post de outra company (ou id inválido) → not_found, sem enfileirar nada', async () => {
    const a = await user()
    const b = await user()
    const mine = await insertPost(a, await insertAccount(a, 'own'))
    const theirs = await insertPost(b, await insertAccount(b, 'own'))
    const { deps, calls } = fakeDeps()

    await expectActionError(reanalyzePosts(deps, ctxOf(a), [mine, theirs]), 'not_found')
    await expectActionError(reanalyzePosts(deps, ctxOf(a), ['x']), 'not_found')
    expect(calls).toEqual([])
  })

  it('0 ou mais de 50 ids → invalid_body', async () => {
    const a = await user()
    const { deps } = fakeDeps()
    await expectActionError(reanalyzePosts(deps, ctxOf(a), []), 'invalid_body')
    await expectActionError(
      reanalyzePosts(deps, ctxOf(a), Array.from({ length: 51 }, () => randomUUID())),
      'invalid_body',
    )
  })
})

describe('searchPosts', () => {
  it('searchPosts sem ai → not_configured; com ai fake devolve hits ordenados', async () => {
    const a = await user()
    const b = await user()
    const own = await insertAccount(a, 'own')
    const rival = await insertAccount(a, 'rival')
    const near = await insertPost(a, rival)
    const mid = await insertPost(a, own)
    const far = await insertPost(a, own)
    await insertAnalysis(a, near, basis(0))
    // Duas análises (modelos): entra uma vez, pela melhor.
    await insertAnalysis(a, mid, basis(1), 'modelo-a')
    await insertAnalysis(a, mid, basis(0).map((v, j) => (j === 1 ? 1 : v)), 'modelo-b')
    await insertAnalysis(a, far, basis(2))
    const alien = await insertPost(b, await insertAccount(b, 'own'))
    await insertAnalysis(b, alien, basis(0))

    await expectActionError(searchPosts(fakeDeps().deps, ctxOf(a), { query: 'chatgpt' }), 'not_configured')

    const embedded: string[] = []
    const ai: AiPort = {
      embed: async (text) => {
        embedded.push(text)
        return basis(0)
      },
    }
    const { deps } = fakeDeps(ai)

    const hits = await searchPosts(deps, ctxOf(a), { query: '  chatgpt  ' })
    expect(embedded).toEqual(['chatgpt'])
    expect(hits.map((h) => h.postId)).toEqual([near, mid, far])
    expect(hits[0]!.similarity).toBeCloseTo(1)
    expect(hits[1]!.similarity).toBeCloseTo(Math.SQRT1_2)
    expect(hits[2]!.similarity).toBeCloseTo(0)

    expect((await searchPosts(deps, ctxOf(a), { query: 'x', kind: 'own' })).map((h) => h.postId)).toEqual([mid, far])
    expect(await searchPosts(deps, ctxOf(a), { query: 'x', limit: 1 })).toHaveLength(1)
  })

  it('platform filtra a busca pela rede do post; desconhecida → invalid_body', async () => {
    const a = await user()
    const ig = await insertPost(a, await insertAccount(a, 'own'))
    const [acc] = await adminSql<{ id: string }[]>`
      insert into public.account (company_id, creator_id, platform, kind, handle, origin)
      values (${a.companyId}, ${await creatorFor(a.companyId, 'rival')}, 'linkedin', 'rival', ${`in-${randomUUID().slice(0, 8)}`}, 'web')
      returning id
    `
    const [li] = await adminSql<{ id: string }[]>`
      insert into public.post (company_id, account_id, platform, external_id, format, analysis_status)
      values (${a.companyId}, ${acc!.id}, 'linkedin', ${randomUUID()}, 'text', 'done')
      returning id
    `
    await insertAnalysis(a, ig, basis(0))
    await insertAnalysis(a, li!.id, basis(1))
    const { deps } = fakeDeps({ embed: async () => basis(0) })

    expect((await searchPosts(deps, ctxOf(a), { query: 'x' })).map((h) => h.postId).sort()).toEqual([ig, li!.id].sort())
    expect((await searchPosts(deps, ctxOf(a), { query: 'x', platform: 'linkedin' })).map((h) => h.postId)).toEqual([li!.id])
    expect((await searchPosts(deps, ctxOf(a), { query: 'x', platform: 'instagram' })).map((h) => h.postId)).toEqual([ig])
    await expectActionError(searchPosts(deps, ctxOf(a), { query: 'x', platform: 'tiktok' as never }), 'invalid_body')
  })

  it('query vazia ou kind desconhecido → invalid_body; embedding com dimensão errada lança', async () => {
    const a = await user()
    const { deps } = fakeDeps({ embed: async () => [1, 2, 3] })
    await expectActionError(searchPosts(deps, ctxOf(a), { query: '   ' }), 'invalid_body')
    await expectActionError(searchPosts(deps, ctxOf(a), { query: 'x', kind: 'all' as never }), 'invalid_body')
    await expect(searchPosts(deps, ctxOf(a), { query: 'x' })).rejects.toThrow(/1536/)
  })

  it('limit fora de 1..50 é limitado à faixa', async () => {
    const a = await user()
    const acc = await insertAccount(a, 'own')
    for (let i = 0; i < 3; i++) await insertAnalysis(a, await insertPost(a, acc), basis(i))
    const { deps } = fakeDeps({ embed: async () => basis(0) })
    expect(await searchPosts(deps, ctxOf(a), { query: 'x', limit: 0 })).toHaveLength(1)
    expect(await searchPosts(deps, ctxOf(a), { query: 'x', limit: 500 })).toHaveLength(3)
  })
})
