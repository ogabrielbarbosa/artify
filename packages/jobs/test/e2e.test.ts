import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import type { PgBoss } from 'pg-boss'
import { schema } from '@repo/db'
import { adminSql, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import type { AI, Post, PlatformSource } from '@repo/integrations'
import { ReelAnalysis } from '../src/analysis/schemas.js'
import { bossEnqueue, createBoss, registerWorkers } from '../src/boss.js'
import { enqueueAnalyzeUrl, enqueueIngest, enqueueReanalyze } from '../src/enqueue.js'
import { endTestSql, fakeAI, fakeDeps, fakeInstagram, fixturePosts } from './fakes.js'
import { created, db, getJob, insertAccount, newCompany, postsOf } from './helpers.js'

// Ponta a ponta pelo pg-boss de verdade (schema próprio), com Instagram e IA
// falsos e as mídias servidas por um HTTP local: enqueue* → worker → analyze_post
// → progresso do job, e o caminho da dead letter quando a análise sempre falha.

const SCHEMA = `pgboss_e2e_${randomBytes(4).toString('hex')}`
let boss: PgBoss
let server: Server
let base: string

const reelResult: ReelAnalysis = {
  transcript: 'Você está usando o ChatGPT errado.',
  spoken_hook: 'Você está usando o ChatGPT errado.',
  hook_framework: 'Você está usando X errado',
  hook_structure: 'Contrarian',
  text_hook: null,
  visual_hook_graphic: null,
  visual_hook_movement: null,
  visual_hook_layout: null,
  visual_format: 'Talking Head',
  audio_hook_structure: null,
  audio_hook_specifics: null,
  topic: 'ChatGPT',
  topic_summary: 'Jeito certo de pedir ao ChatGPT.',
  content_structure: 'Problem/Solution',
  cta: null,
  content_type: 'Take',
  hook_score: 7,
  strengths: ['Gancho contrário claro'],
  weaknesses: [],
  words_per_minute: null,
  cuts_first_10s: null,
  energy: null,
}
const slidesResult = {
  slides: [{ index: 1, text: '5 erros no Instagram', role: 'hook' }],
  hook_framework: 'X erros em Y',
  hook_structure: null,
  text_hook: null,
  topic: 'Instagram',
  topic_summary: 'Erros que travam o crescimento.',
  content_structure: 'Listicle',
  cta: null,
  content_type: 'Take',
  hook_score: 7,
  strengths: ['Gancho contrário claro'],
  weaknesses: [],
}

const okAI = (): AI =>
  fakeAI({
    structured: (async ({ schema: s }: { schema: unknown }) =>
      s === ReelAnalysis ? reelResult : slidesResult) as AI['structured'],
  })
const failingAI = (): AI =>
  fakeAI({
    structured: async () => {
      throw new Error('gemini fora do ar')
    },
  })

// Os workers são registrados uma vez; cada teste troca o Instagram e a IA por trás deles.
let instagram: PlatformSource = fakeInstagram()
let ai: AI = okAI()
const deps = fakeDeps({
  ai: {
    get analysisModel() {
      return ai.analysisModel
    },
    structured: (a) => ai.structured(a),
    embed: (t) => ai.embed(t),
    searchWeb: (q) => ai.searchWeb(q),
    generateImage: (a) => ai.generateImage(a),
  },
})
Object.assign(deps.platforms.instagram, {
  fetchProfile: (h: string) => instagram.fetchProfile(h),
  fetchPosts: (h: string, o: { limit: number; newerThan?: Date }) => instagram.fetchPosts(h, o),
  fetchPost: (u: string) => instagram.fetchPost(u),
})

/** Mídias das fixtures apontando para o servidor local (reel → vídeo, o resto → slides). */
const localMedia = (p: Post): Post => ({
  ...p,
  media:
    p.format === 'reel'
      ? { videoUrl: `${base}/reel.mp4`, slideUrls: [] }
      : { videoUrl: null, slideUrls: [`${base}/slide-1.jpg`, `${base}/slide-2.jpg`] },
})

beforeAll(async () => {
  server = createServer(async (req, res) => {
    try {
      const body = await readFile(new URL(`./assets${new URL(req.url!, 'http://x').pathname}`, import.meta.url))
      res.writeHead(200).end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  boss = createBoss(databaseUrl, { schema: SCHEMA })
  boss.on('error', (err) => console.error(err))
  await boss.start()
  deps.enqueue = bossEnqueue(boss)
  await registerWorkers(boss, deps)
  // Depois do registerWorkers (que reaplica a config de produção): mesmas filas
  // e dead letters, mas 2 tentativas sem espera, para o teste não levar minutos.
  for (const name of ['ingest_account', 'analyze_url', 'analyze_post', 'reanalyze_post'] as const) {
    await boss.updateQueue(name, { retryLimit: 1, retryDelay: 0, retryBackoff: false })
  }
})

afterAll(async () => {
  await boss.stop({ graceful: false })
  server.closeAllConnections()
  await new Promise((r) => server.close(r))
  await adminSql.unsafe(`drop schema if exists ${SCHEMA} cascade`)
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

async function waitFor<T>(read: () => Promise<T>, done: (v: T) => boolean, timeoutMs = 40_000): Promise<T> {
  const until = Date.now() + timeoutMs
  for (;;) {
    const v = await read()
    if (done(v) || Date.now() > until) return v
    await new Promise((r) => setTimeout(r, 250))
  }
}

const closed = (j: { status: string }) => j.status === 'succeeded' || j.status === 'failed'
const origin = (userId: string) => ({ origin: 'web' as const, originDetail: null, createdBy: userId })

describe('ponta a ponta pelo pg-boss', () => {
  it('ingestão: ingest_account → analyze_post de cada post → job succeeded com progress = total', async () => {
    const posts = fixturePosts().slice(0, 3).map(localMedia)
    expect(posts.map((p) => p.format)).toEqual(['reel', 'carousel', 'image'])
    instagram = fakeInstagram({ posts })
    ai = okAI()
    const u = await newCompany()
    const accountId = await insertAccount(u)

    const { jobId } = await enqueueIngest(deps, { companyId: u.companyId, accountId, ...origin(u.userId) })

    const job = await waitFor(() => getJob(jobId), closed)
    expect(job).toMatchObject({ status: 'succeeded', total: 3, progress: 3, error: null })
    const rows = await postsOf(u.companyId, accountId)
    expect(rows.map((p) => p.analysisStatus)).toEqual(['done', 'done', 'done'])
    for (const p of rows) {
      const analyses = await db().select().from(schema.postAnalysis).where(eq(schema.postAnalysis.postId, p.id))
      expect(analyses).toHaveLength(1)
    }
  }, 60_000)

  it('analyze_post que falha em todas as tentativas → dead letter → post failed e o job fecha', async () => {
    instagram = fakeInstagram({ posts: fixturePosts().slice(0, 1).map(localMedia) })
    ai = failingAI()
    const u = await newCompany()
    const accountId = await insertAccount(u)

    const { jobId } = await enqueueIngest(deps, { companyId: u.companyId, accountId, ...origin(u.userId) })

    const job = await waitFor(() => getJob(jobId), closed)
    expect(job).toMatchObject({ status: 'succeeded', total: 1, progress: 1 })
    const [post] = await postsOf(u.companyId, accountId)
    expect(post).toMatchObject({ analysisStatus: 'failed', analysisError: 'retries_exhausted: gemini fora do ar' })
  }, 60_000)

  it('analyze_url: link avulso → conta reference → analyze_post → job succeeded', async () => {
    const post = localMedia(fixturePosts()[0]!)
    instagram = fakeInstagram({ post })
    ai = okAI()
    const u = await newCompany()

    const { jobId } = await enqueueAnalyzeUrl(deps, {
      platform: 'instagram',
      companyId: u.companyId,
      url: `https://www.instagram.com/reel/${post.externalId}/`,
      ...origin(u.userId),
    })

    const job = await waitFor(() => getJob(jobId), closed)
    expect(job).toMatchObject({ status: 'succeeded', total: 1, progress: 1 })
    const [account] = await db().select().from(schema.account).where(eq(schema.account.id, job.accountId!))
    expect(account).toMatchObject({ kind: 'reference', handle: post.ownerHandle.toLowerCase() })
    const [row] = await postsOf(u.companyId, job.accountId!)
    expect(row).toMatchObject({ externalId: post.externalId, analysisStatus: 'done' })
  }, 60_000)

  /** Post de reel já analisado (análise antiga do mesmo model), com a URL da fixture. */
  async function analyzedPost() {
    const post = localMedia(fixturePosts()[0]!)
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const [row] = await db()
      .insert(schema.post)
      .values({ companyId: u.companyId, accountId, externalId: post.externalId, format: 'reel', url: post.url, analysisStatus: 'done' })
      .returning({ id: schema.post.id })
    await db()
      .insert(schema.postAnalysis)
      .values({ companyId: u.companyId, postId: row!.id, model: ai.analysisModel, topic: 'antigo' })
    return { u, post, postId: row!.id }
  }
  const analysesOf = (postId: string) =>
    db().select().from(schema.postAnalysis).where(eq(schema.postAnalysis.postId, postId))

  it('reanalyze_post: busca de novo → analyze_post com replace → análise substituída e job succeeded', async () => {
    ai = okAI()
    const { u, post, postId } = await analyzedPost()
    instagram = fakeInstagram({ post })

    const { jobId } = await enqueueReanalyze(deps, { companyId: u.companyId, postId, ...origin(u.userId) })

    const job = await waitFor(() => getJob(jobId), closed)
    expect(job).toMatchObject({ kind: 'reanalyze_post', status: 'succeeded', total: 1, progress: 1 })
    const [row] = await db().select().from(schema.post).where(eq(schema.post.id, postId))
    expect(row!.analysisStatus).toBe('done')
    const analyses = await analysesOf(postId)
    expect(analyses).toHaveLength(1)
    expect(analyses[0]!.topic).toBe(reelResult.topic)
  }, 60_000)

  it('reanalyze_post que falha em todas as tentativas → job_failed → job failed e o post volta a done', async () => {
    ai = okAI()
    const { u, postId } = await analyzedPost()
    instagram = fakeInstagram()
    instagram.fetchPost = async () => {
      throw new Error('apify fora do ar')
    }

    const { jobId } = await enqueueReanalyze(deps, { companyId: u.companyId, postId, ...origin(u.userId) })

    const job = await waitFor(() => getJob(jobId), closed)
    expect(job).toMatchObject({ status: 'failed', error: 'retries_exhausted: apify fora do ar' })
    const [row] = await db().select().from(schema.post).where(eq(schema.post.id, postId))
    expect(row).toMatchObject({ analysisStatus: 'done', analysisError: null })
    expect((await analysesOf(postId))[0]!.topic).toBe('antigo')
  }, 60_000)
})
