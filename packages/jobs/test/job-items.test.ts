import { afterAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import type { Post } from '@repo/integrations'
import { cancelJob } from '../src/cancel.js'
import { JOB_ITEM_RAW_MAX_BYTES } from '../src/config.js'
import { analyzeUrl } from '../src/handlers/analyze-url.js'
import { cleanupJobItems } from '../src/handlers/job-item-cleanup.js'
import { ingestAccount } from '../src/handlers/ingest-account.js'
import { syncAccount } from '../src/handlers/sync-account.js'
import { createJob } from '../src/store/jobs.js'
import { boundedRaw } from '../src/store/job-items.js'
import { endTestSql, FIXED_NOW, fakeDeps, fakeInstagram, fixturePosts, testSql } from './fakes.js'
import { created, getJob, insertAccount, newCompany, newJob, postsOf } from './helpers.js'

// I — itens brutos da coleta (`job_item`).

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

type ItemRow = { position: number; external_id: string | null; post_id: string | null; fate: string; raw: unknown; source: string }
const itemsOf = (jobId: string) =>
  adminSql<ItemRow[]>`select position, external_id, post_id, fate, raw, source from job_item where job_id = ${jobId} order by position`

const DAY = 86_400_000

async function scenario(kind: 'ingest_account' | 'sync_account' = 'ingest_account') {
  const u = await newCompany()
  const accountId = await insertAccount(u)
  const jobId = await newJob(u, accountId, kind)
  return { ...u, accountId, jobId }
}

describe('collectAccount grava job_item', () => {
  it('ingest: um item por post, com o bruto, fate new e o post ligado', async () => {
    const s = await scenario()
    const posts = fixturePosts()
    await ingestAccount(fakeDeps(), { accountId: s.accountId, companyId: s.companyId, jobId: s.jobId })
    const items = await itemsOf(s.jobId)
    expect(items).toHaveLength(posts.length)
    expect(items.every((i) => i.fate === 'new' && i.source === 'apify' && i.post_id !== null)).toBe(true)
    expect(items[0]!.external_id).toBe(posts[0]!.externalId)
    expect(items[0]!.raw).toEqual(posts[0]!.raw)
  })

  it('sync: fora da janela vira skipped_old, fixado antigo skipped_pinned, já existente existing', async () => {
    const base = fixturePosts()[0]!
    const recent = (id: string): Post => ({ ...base, externalId: id, postedAt: new Date(FIXED_NOW.getTime() - DAY), isPinned: false })
    const old: Post = { ...base, externalId: 'OLD1', postedAt: new Date(FIXED_NOW.getTime() - 400 * DAY), isPinned: false }
    const pinned: Post = { ...base, externalId: 'PIN1', postedAt: new Date(FIXED_NOW.getTime() - 400 * DAY), isPinned: true }
    const s = await scenario('sync_account')
    // O primeiro sync traz R1; o segundo, R1 de novo (existing) e R2 (new).
    await syncAccount(fakeDeps({ instagram: fakeInstagram({ posts: [recent('R1')] }) }), {
      accountId: s.accountId,
      companyId: s.companyId,
      jobId: s.jobId,
    })
    const second = await newJob(s, s.accountId, 'sync_account')
    await syncAccount(fakeDeps({ instagram: fakeInstagram({ posts: [recent('R1'), recent('R2'), old, pinned] }) }), {
      accountId: s.accountId,
      companyId: s.companyId,
      jobId: second,
    })
    const items = await itemsOf(second)
    expect(items.map((i) => [i.external_id, i.fate])).toEqual([
      ['R1', 'existing'],
      ['R2', 'new'],
      ['OLD1', 'skipped_old'],
      ['PIN1', 'skipped_pinned'],
    ])
    expect(items[2]!.post_id).toBeNull()
  })

  it('post sem raw grava o item com bruto null em vez de derrubar a coleta', async () => {
    const s = await scenario()
    const { raw: _raw, ...noRaw } = fixturePosts()[0]!
    await ingestAccount(fakeDeps({ instagram: fakeInstagram({ posts: [noRaw as Post] }) }), {
      accountId: s.accountId,
      companyId: s.companyId,
      jobId: s.jobId,
    })
    const items = await itemsOf(s.jobId)
    expect(items).toHaveLength(1)
    expect(items[0]!.raw).toBeNull()
  })

  it('retry do mesmo job não duplica os itens', async () => {
    const s = await scenario()
    const data = { accountId: s.accountId, companyId: s.companyId, jobId: s.jobId }
    await ingestAccount(fakeDeps(), data)
    await ingestAccount(fakeDeps(), data)
    expect(await itemsOf(s.jobId)).toHaveLength(fixturePosts().length)
  })

  it('cancelado durante o fetch: grava posts e itens, não enfileira análise', async () => {
    const s = await scenario()
    const ig = fakeInstagram()
    const fetchPosts = ig.fetchPosts.bind(ig)
    ig.fetchPosts = async (h, o) => {
      await cancelJob(testSql(), { jobId: s.jobId, canceledBy: s.userId })
      return fetchPosts(h, o)
    }
    const deps = fakeDeps({ instagram: ig })
    await ingestAccount(deps, { accountId: s.accountId, companyId: s.companyId, jobId: s.jobId })
    const posts = await postsOf(s.companyId, s.accountId)
    expect(posts.length).toBeGreaterThan(0)
    expect(posts.every((p) => p.analysisStatus === 'pending')).toBe(true)
    expect(await itemsOf(s.jobId)).toHaveLength(posts.length)
    expect(deps.enqueued.filter((c) => c.queue === 'analyze_post')).toEqual([])
    expect((await getJob(s.jobId)).status).toBe('canceled')
  })

  it('cancelado antes de começar: não busca nada', async () => {
    const s = await scenario()
    await cancelJob(testSql(), { jobId: s.jobId, canceledBy: s.userId })
    const deps = fakeDeps()
    await ingestAccount(deps, { accountId: s.accountId, companyId: s.companyId, jobId: s.jobId })
    expect(deps.instagram.calls.fetchProfile).toEqual([])
    expect(deps.instagram.calls.fetchPosts).toEqual([])
  })
})

describe('analyzeUrl grava job_item', () => {
  it('um item com o bruto do post', async () => {
    const u = await newCompany()
    const jobId = await createJob(testSql(), { companyId: u.companyId, kind: 'analyze_url', origin: 'web', originDetail: null, createdBy: u.userId })
    const post = fixturePosts()[0]!
    await analyzeUrl(fakeDeps({ instagram: fakeInstagram({ post }) }), {
      companyId: u.companyId,
      jobId,
      url: post.url,
      platform: 'instagram',
      createdBy: u.userId,
      origin: 'web',
      originDetail: null,
    })
    const items = await itemsOf(jobId)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ position: 0, external_id: post.externalId, fate: 'new' })
    expect(items[0]!.raw).toEqual(post.raw)
  })
})

describe('boundedRaw', () => {
  it('bruto acima do teto vira marcador com o tamanho', () => {
    const big = { caption: 'x'.repeat(JOB_ITEM_RAW_MAX_BYTES + 10) }
    const out = boundedRaw(big) as { truncated: boolean; bytes: number }
    expect(out.truncated).toBe(true)
    expect(out.bytes).toBeGreaterThan(JOB_ITEM_RAW_MAX_BYTES)
    expect(boundedRaw({ a: 1 })).toEqual({ a: 1 })
    expect(boundedRaw(undefined)).toBeNull()
  })
})

describe('cleanupJobItems', () => {
  it('apaga só os itens com mais de 30 dias', async () => {
    const s = await scenario()
    await ingestAccount(fakeDeps(), { accountId: s.accountId, companyId: s.companyId, jobId: s.jobId })
    const [first] = await adminSql<{ id: string }[]>`select id from job_item where job_id = ${s.jobId} order by position limit 1`
    await adminSql`update job_item set created_at = ${new Date(FIXED_NOW.getTime() - 31 * DAY)} where id = ${first!.id}`
    const before = (await itemsOf(s.jobId)).length
    await cleanupJobItems({ sql: testSql(), now: () => FIXED_NOW })
    expect((await itemsOf(s.jobId)).length).toBe(before - 1)
  })
})
