import { eq } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { schema } from '@repo/db'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { REDDIT_POSTS_PER_SUBREDDIT } from '../src/config.js'
import { dailyReddit, syncReddit } from '../src/handlers/reddit.js'
import { createJob } from '../src/store/jobs.js'
import { endTestSql, fakeDeps, fixtureRedditPosts, testSql } from './fakes.js'
import { created, db, getJob, newCompany } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

type U = { userId: string; companyId: string }

async function insertSubreddit(u: U, name: string, isActive = true): Promise<string> {
  const [row] = await db()
    .insert(schema.subreddit)
    .values({ companyId: u.companyId, name, isActive, origin: 'web', createdBy: u.userId })
    .returning({ id: schema.subreddit.id })
  return row!.id
}

function newRedditJob(u: U) {
  return createJob(testSql(), {
    companyId: u.companyId,
    kind: 'sync_reddit',
    origin: 'web',
    originDetail: null,
    createdBy: u.userId,
  })
}

const redditPostsOf = (companyId: string) =>
  db().select().from(schema.redditPost).where(eq(schema.redditPost.companyId, companyId))

describe('syncReddit', () => {
  it('grava posts ligados ao subreddit certo', async () => {
    const u = await newCompany()
    const entrepreneur = await insertSubreddit(u, 'entrepreneur')
    await insertSubreddit(u, 'marketing', false)
    const jobId = await newRedditJob(u)
    const fetched: { names: string[]; perSubreddit: number }[] = []
    const posts = fixtureRedditPosts()
    const deps = fakeDeps({
      reddit: {
        async fetchTop(names, perSubreddit) {
          fetched.push({ names, perSubreddit })
          return posts
        },
      },
    })

    await syncReddit(deps, { companyId: u.companyId, jobId })

    expect(fetched).toEqual([{ names: ['entrepreneur'], perSubreddit: REDDIT_POSTS_PER_SUBREDDIT }])
    const rows = await redditPostsOf(u.companyId)
    const expected = posts.filter((p) => p.subreddit === 'entrepreneur')
    expect(expected.length).toBeGreaterThan(0)
    expect(rows.map((r) => r.externalId).sort()).toEqual(expected.map((p) => p.externalId).sort())
    expect(rows.every((r) => r.subredditId === entrepreneur)).toBe(true)
    const first = expected[0]!
    const row = rows.find((r) => r.externalId === first.externalId)!
    expect(row).toMatchObject({
      title: first.title,
      body: first.body,
      score: first.score,
      numComments: first.numComments,
      url: first.url,
      postedAt: first.postedAt,
    })

    const job = await getJob(jobId)
    expect(job).toMatchObject({ status: 'succeeded', total: 0, progress: 0, error: null })
    expect(job.startedAt).not.toBeNull()
    expect(job.finishedAt).not.toBeNull()
  })

  it('rodar duas vezes atualiza score sem duplicar', async () => {
    const u = await newCompany()
    await insertSubreddit(u, 'entrepreneur')
    const posts = fixtureRedditPosts().filter((p) => p.subreddit === 'entrepreneur')
    const target = posts[0]!

    await syncReddit(fakeDeps({ reddit: { fetchTop: async () => posts } }), {
      companyId: u.companyId,
      jobId: await newRedditJob(u),
    })
    const bumped = posts.map((p) =>
      p.externalId === target.externalId
        ? { ...p, score: p.score + 500, numComments: p.numComments + 7, title: `${p.title} (editado)` }
        : p,
    )
    await syncReddit(fakeDeps({ reddit: { fetchTop: async () => bumped } }), {
      companyId: u.companyId,
      jobId: await newRedditJob(u),
    })

    const rows = await redditPostsOf(u.companyId)
    expect(rows).toHaveLength(posts.length)
    const row = rows.find((r) => r.externalId === target.externalId)!
    expect(row.score).toBe(target.score + 500)
    expect(row.numComments).toBe(target.numComments + 7)
    expect(row.title).toBe(`${target.title} (editado)`)
  })

  it('sem subreddit ativo não chama o Apify e fecha o job como succeeded', async () => {
    const u = await newCompany()
    await insertSubreddit(u, 'entrepreneur', false)
    const jobId = await newRedditJob(u)
    let calls = 0
    const deps = fakeDeps({
      reddit: {
        async fetchTop() {
          calls++
          return []
        },
      },
    })

    await syncReddit(deps, { companyId: u.companyId, jobId })

    expect(calls).toBe(0)
    expect(await getJob(jobId)).toMatchObject({ status: 'succeeded', total: 0 })
    expect(await redditPostsOf(u.companyId)).toHaveLength(0)
  })

  it('descarta post de subreddit que não é da company e não mistura companies', async () => {
    const a = await newCompany()
    const b = await newCompany()
    await insertSubreddit(a, 'entrepreneur')
    await insertSubreddit(b, 'marketing')
    const posts = fixtureRedditPosts()
    const stray = { ...posts[0]!, externalId: 'stray1', subreddit: 'naoseguido' }

    await syncReddit(fakeDeps({ reddit: { fetchTop: async () => [...posts, stray] } }), {
      companyId: a.companyId,
      jobId: await newRedditJob(a),
    })

    const rows = await redditPostsOf(a.companyId)
    expect(rows.map((r) => r.externalId)).not.toContain('stray1')
    expect(rows.map((r) => r.externalId).sort()).toEqual(
      posts.filter((p) => p.subreddit === 'entrepreneur').map((p) => p.externalId).sort(),
    )
    expect(await redditPostsOf(b.companyId)).toHaveLength(0)
  })
})

describe('dailyReddit', () => {
  it('dailyReddit ignora company sem subreddit ativo', async () => {
    const withActive = await newCompany()
    await insertSubreddit(withActive, 'entrepreneur')
    await insertSubreddit(withActive, 'marketing')
    const onlyInactive = await newCompany()
    await insertSubreddit(onlyInactive, 'entrepreneur', false)
    const none = await newCompany()

    const deps = fakeDeps()
    await dailyReddit(deps)

    const mine = new Set([withActive.companyId, onlyInactive.companyId, none.companyId])
    const calls = deps.enqueued.filter((c) => mine.has(c.data.companyId))
    expect(calls.map((c) => c.queue)).toEqual(['sync_reddit'])
    expect(calls[0]!.data.companyId).toBe(withActive.companyId)

    const job = await getJob(calls[0]!.data.jobId)
    expect(job).toMatchObject({
      companyId: withActive.companyId,
      kind: 'sync_reddit',
      status: 'queued',
      origin: 'automation',
      originDetail: 'daily_reddit',
      createdBy: null,
    })
    for (const c of [onlyInactive, none]) {
      const jobs = await db().select().from(schema.job).where(eq(schema.job.companyId, c.companyId))
      expect(jobs).toHaveLength(0)
    }
  })
})
