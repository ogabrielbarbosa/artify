import { afterAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { emitUsage, setUsageListener, type UsageEvent } from '@repo/integrations'
import { upsertPosts } from '../src/store/posts.js'
import { runWithUsageContext } from '../src/usage/context.js'
import { createUsageRecorder } from '../src/usage/record.js'
import { endTestSql, FIXED_NOW, fixturePosts, testSql } from './fakes.js'
import { created, insertAccount, newCompany, newJob } from './helpers.js'

afterAll(async () => {
  setUsageListener(null)
  await adminSql`delete from usage_event where sku like 'teste-%'`
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

type Row = {
  company_id: string | null
  queue: string | null
  post_id: string | null
  job_id: string | null
  content_kind: string | null
  input_tokens: number
  output_tokens: number
  cost_usd: string | null
  external_id: string | null
}
const rowsOf = (sku: string) =>
  adminSql<Row[]>`select company_id, queue, post_id, job_id, content_kind, input_tokens, output_tokens, cost_usd, external_id
                  from usage_event where sku = ${sku} order by created_at`

const gemini = (sku: string): UsageEvent => ({
  provider: 'gemini',
  operation: 'structured',
  sku,
  inputTokens: 100,
  outputTokens: 25,
  cachedTokens: 0,
  searchQueries: 0,
})

describe('createUsageRecorder', () => {
  it('grava o evento com a company, a fila, o post e o formato do job que rodava', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const jobId = await newJob(u, accountId)
    const reel = { ...fixturePosts()[0]!, format: 'reel' as const }
    const [p] = await upsertPosts(testSql(), {
      companyId: u.companyId,
      accountId,
      platform: 'instagram',
      jobId,
      posts: [reel],
      capturedAt: FIXED_NOW,
    })
    const rec = createUsageRecorder(testSql())
    setUsageListener(rec)

    await runWithUsageContext(
      { name: 'analyze_post', id: crypto.randomUUID(), data: { companyId: u.companyId, postId: p!.postId, jobId } },
      async () => emitUsage(gemini('teste-ctx')),
    )
    await rec.flush()

    expect(await rowsOf('teste-ctx')).toEqual([
      {
        company_id: u.companyId,
        queue: 'analyze_post',
        post_id: p!.postId,
        job_id: jobId,
        content_kind: 'video',
        input_tokens: 100,
        output_tokens: 25,
        cost_usd: null,
        external_id: null,
      },
    ])
  })

  it('Apify grava o custo e o runId; fora de job, sem company nem fila', async () => {
    const rec = createUsageRecorder(testSql())
    setUsageListener(rec)
    emitUsage({ provider: 'apify', operation: 'actor', sku: 'teste-actor', externalId: 'run9', costUsd: 0.004 })
    await rec.flush()
    expect(await rowsOf('teste-actor')).toEqual([
      expect.objectContaining({ company_id: null, queue: null, cost_usd: '0.004000', external_id: 'run9', content_kind: null }),
    ])
  })

  it('imagem gerada grava operation image e a contagem em images', async () => {
    const rec = createUsageRecorder(testSql())
    setUsageListener(rec)
    emitUsage({ provider: 'gemini', operation: 'image', sku: 'teste-image', inputTokens: 10, outputTokens: 0, cachedTokens: 0, searchQueries: 0, images: 1 })
    emitUsage(gemini('teste-sem-image'))
    await rec.flush()
    expect(await adminSql`select operation, images from usage_event where sku = 'teste-image'`).toEqual([{ operation: 'image', images: 1 }])
    expect(await adminSql`select images from usage_event where sku = 'teste-sem-image'`).toEqual([{ images: 0 }])
  })

  it('jobs concorrentes não misturam o contexto', async () => {
    const a = await newCompany()
    const b = await newCompany()
    const rec = createUsageRecorder(testSql())
    setUsageListener(rec)
    const run = (companyId: string, delay: number) =>
      runWithUsageContext({ name: 'research_day', id: crypto.randomUUID(), data: { companyId } }, async () => {
        await new Promise((r) => setTimeout(r, delay))
        emitUsage(gemini('teste-conc'))
      })
    await Promise.all([run(a.companyId, 20), run(b.companyId, 0)])
    await rec.flush()
    const companies = (await rowsOf('teste-conc')).map((r) => r.company_id)
    expect(companies.sort()).toEqual([a.companyId, b.companyId].sort())
  })

  it('falha ao gravar não lança', async () => {
    const rec = createUsageRecorder(testSql())
    setUsageListener(rec)
    const warn = console.warn
    const warned: unknown[] = []
    console.warn = (...args: unknown[]) => void warned.push(args)
    // company inexistente viola a FK: o insert falha, o recorder só avisa.
    await runWithUsageContext({ name: 'research_day', id: crypto.randomUUID(), data: { companyId: crypto.randomUUID() } }, async () =>
      emitUsage(gemini('teste-falha')),
    )
    await rec.flush()
    console.warn = warn
    expect(warned).toHaveLength(1)
    expect(await rowsOf('teste-falha')).toEqual([])
  })
})
