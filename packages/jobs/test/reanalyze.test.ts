import { eq } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { schema } from '@repo/db'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import type { Enqueue, QueueName } from '../src/deps.js'
import { enqueueReanalyze } from '../src/enqueue.js'
import { reanalyzePost } from '../src/handlers/reanalyze-post.js'
import { endTestSql, fakeDeps, fakeInstagram, fixturePosts, testSql } from './fakes.js'
import { created, db, getJob, insertAccount, newCompany, newJob, snapshotsOf } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

const origin = (userId: string) => ({ origin: 'web' as const, originDetail: null, createdBy: userId })

/** Post já analisado de uma conta, com a URL e o shortCode da 1ª fixture. */
async function scenario(opts: { withAnalysis?: boolean } = {}) {
  const u = await newCompany()
  const accountId = await insertAccount(u, { kind: 'rival', handle: 'rival1' })
  const fixture = fixturePosts()[0]!
  const [post] = await db()
    .insert(schema.post)
    .values({
      companyId: u.companyId,
      accountId,
      externalId: fixture.externalId,
      format: fixture.format,
      url: fixture.url,
      views: 10,
      likes: 1,
      analysisStatus: 'done',
    })
    .returning({ id: schema.post.id })
  if (opts.withAnalysis ?? true) {
    await db().insert(schema.postAnalysis).values({ companyId: u.companyId, postId: post!.id, model: 'fake-model' })
  }
  return { ...u, accountId, postId: post!.id, fixture }
}

const getPost = async (id: string) => (await db().select().from(schema.post).where(eq(schema.post.id, id)))[0]!

describe('enqueueReanalyze', () => {
  it('cria o job reanalyze_post (conta do post, origem), marca o post pending e envia na mesma transação', async () => {
    const s = await scenario()
    await db().update(schema.post).set({ analysisError: 'velho' }).where(eq(schema.post.id, s.postId))
    const sent: { queue: QueueName; data: any; inTx: boolean }[] = []
    const enqueue: Enqueue = async (queue, data, opts) => {
      sent.push({ queue, data, inTx: opts?.tx !== undefined })
    }

    const { jobId } = await enqueueReanalyze(
      { sql: testSql(), enqueue },
      { companyId: s.companyId, postId: s.postId, origin: 'mcp', originDetail: 'ChatGPT', createdBy: s.userId },
    )

    expect(await getJob(jobId)).toMatchObject({
      kind: 'reanalyze_post',
      status: 'queued',
      accountId: s.accountId,
      origin: 'mcp',
      originDetail: 'ChatGPT',
      createdBy: s.userId,
    })
    expect(await getPost(s.postId)).toMatchObject({ analysisStatus: 'pending', analysisError: null })
    expect(sent).toEqual([
      { queue: 'reanalyze_post', data: { companyId: s.companyId, jobId, postId: s.postId }, inTx: true },
    ])
  })

  it('se a fila recusa, nem o job nem o pending ficam', async () => {
    const s = await scenario()
    const enqueue: Enqueue = async () => {
      throw new Error('fila recusou')
    }
    await expect(
      enqueueReanalyze({ sql: testSql(), enqueue }, { companyId: s.companyId, postId: s.postId, ...origin(s.userId) }),
    ).rejects.toThrow('fila recusou')
    expect((await getPost(s.postId)).analysisStatus).toBe('done')
    const jobs = await db().select().from(schema.job).where(eq(schema.job.companyId, s.companyId))
    expect(jobs).toHaveLength(0)
  })

  it('post de outra company não é enfileirado', async () => {
    const s = await scenario()
    const other = await newCompany()
    const enqueue: Enqueue = async () => {}
    await expect(
      enqueueReanalyze({ sql: testSql(), enqueue }, { companyId: other.companyId, postId: s.postId, ...origin(other.userId) }),
    ).rejects.toThrow(/post/)
    expect((await getPost(s.postId)).analysisStatus).toBe('done')
  })
})

describe('reanalyzePost (handler)', () => {
  it('handler reanalyze: busca mídia nova e enfileira analyze_post com replace', async () => {
    const s = await scenario()
    const jobId = await newJob(s, s.accountId, 'reanalyze_post')
    const fresh = { ...s.fixture, views: 5000, likes: 300 }
    const fetched: string[] = []
    const instagram = fakeInstagram({ post: fresh })
    instagram.fetchPost = async (url) => {
      fetched.push(url)
      return fresh
    }
    const deps = fakeDeps({ instagram })

    await reanalyzePost(deps, { companyId: s.companyId, jobId, postId: s.postId })

    expect(fetched).toEqual([s.fixture.url])
    expect(await getPost(s.postId)).toMatchObject({ views: 5000, likes: 300 })
    expect(await snapshotsOf(s.postId)).toHaveLength(1)
    // Não criou outro post: o shortCode é o do post reanalisado.
    const posts = await db().select().from(schema.post).where(eq(schema.post.companyId, s.companyId))
    expect(posts).toHaveLength(1)
    expect(await getJob(jobId)).toMatchObject({ status: 'running', total: 1, progress: 0 })
    expect(deps.enqueued).toEqual([
      {
        queue: 'analyze_post',
        data: { postId: s.postId, companyId: s.companyId, jobId, media: fresh.media, replace: true },
      },
    ])
  })

  it('handler reanalyze: post apagado no Instagram → job failed not_found, sem lançar', async () => {
    const s = await scenario()
    await db().update(schema.post).set({ analysisStatus: 'pending' }).where(eq(schema.post.id, s.postId))
    const jobId = await newJob(s, s.accountId, 'reanalyze_post')
    const deps = fakeDeps({ instagram: fakeInstagram({ post: null }) })

    await expect(reanalyzePost(deps, { companyId: s.companyId, jobId, postId: s.postId })).resolves.toBeUndefined()

    expect(await getJob(jobId)).toMatchObject({ status: 'failed', error: 'not_found' })
    expect(deps.enqueued).toEqual([])
    // A análise anterior continua valendo: o post volta a done.
    expect(await getPost(s.postId)).toMatchObject({ analysisStatus: 'done', analysisError: null })
  })

  it('post diferente devolvido no lugar → not_found, sem sobrescrever', async () => {
    const s = await scenario()
    await db().update(schema.post).set({ analysisStatus: 'pending' }).where(eq(schema.post.id, s.postId))
    const jobId = await newJob(s, s.accountId, 'reanalyze_post')
    const other = { ...s.fixture, externalId: 'OUTRO123', views: 9999 }
    const deps = fakeDeps({ instagram: fakeInstagram({ post: other }) })

    await reanalyzePost(deps, { companyId: s.companyId, jobId, postId: s.postId })

    expect(await getJob(jobId)).toMatchObject({ status: 'failed', error: 'not_found' })
    expect(deps.enqueued).toEqual([])
    expect(await getPost(s.postId)).toMatchObject({ views: 10, externalId: s.fixture.externalId, analysisStatus: 'done' })
    expect(await db().select().from(schema.post).where(eq(schema.post.companyId, s.companyId))).toHaveLength(1)
  })

  it('sem análise anterior, o post apagado no Instagram fica failed not_found', async () => {
    const s = await scenario({ withAnalysis: false })
    await db().update(schema.post).set({ analysisStatus: 'pending' }).where(eq(schema.post.id, s.postId))
    const jobId = await newJob(s, s.accountId, 'reanalyze_post')
    await reanalyzePost(fakeDeps({ instagram: fakeInstagram({ post: null }) }), {
      companyId: s.companyId,
      jobId,
      postId: s.postId,
    })
    expect(await getPost(s.postId)).toMatchObject({ analysisStatus: 'failed', analysisError: 'not_found' })
  })

  it('post apagado no app antes do worker → job failed not_found', async () => {
    const s = await scenario()
    const jobId = await newJob(s, s.accountId, 'reanalyze_post')
    await db().delete(schema.post).where(eq(schema.post.id, s.postId))
    const deps = fakeDeps()
    await reanalyzePost(deps, { companyId: s.companyId, jobId, postId: s.postId })
    expect(await getJob(jobId)).toMatchObject({ status: 'failed', error: 'not_found' })
    expect(deps.enqueued).toEqual([])
  })

  it('erro do Apify propaga para o retry', async () => {
    const s = await scenario()
    const jobId = await newJob(s, s.accountId, 'reanalyze_post')
    const instagram = fakeInstagram()
    instagram.fetchPost = async () => {
      throw new Error('apify run failed')
    }
    await expect(
      reanalyzePost(fakeDeps({ instagram }), { companyId: s.companyId, jobId, postId: s.postId }),
    ).rejects.toThrow('apify run failed')
  })
})
