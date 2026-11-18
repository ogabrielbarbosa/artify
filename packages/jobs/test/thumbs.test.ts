import { afterAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { ingestAccount } from '../src/handlers/ingest-account.js'
import { THUMB_BUCKET } from '../src/store/thumbs.js'
import { endTestSql, fakeAvatars, fakeDeps, fixturePosts } from './fakes.js'
import { created, insertAccount, newCompany, newJob, postsOf } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

async function scenario() {
  const u = await newCompany()
  const accountId = await insertAccount(u)
  const jobId = await newJob(u, accountId)
  return { ...u, accountId, jobId }
}

describe('capas dos posts no Storage', () => {
  it('a coleta guarda a capa no bucket post-thumbs e grava o link nosso no post', async () => {
    const s = await scenario()
    const deps = fakeDeps()
    await ingestAccount(deps, { accountId: s.accountId, companyId: s.companyId, jobId: s.jobId })

    const posts = await postsOf(s.companyId, s.accountId)
    const withThumb = fixturePosts().filter((p) => p.thumbnailUrl)
    expect(withThumb.length).toBeGreaterThan(0)
    expect(deps.avatars.puts.filter((x) => x.bucket === THUMB_BUCKET)).toHaveLength(withThumb.length)
    for (const p of posts.filter((x) => withThumb.some((w) => w.externalId === x.externalId))) {
      const path = `${s.companyId}/${p.id}.jpg`
      expect(deps.avatars.puts).toContainEqual({ bucket: THUMB_BUCKET, path, contentType: 'image/jpeg' })
      expect(p.thumbnailUrl).toBe(deps.avatars.publicUrl(THUMB_BUCKET, path))
    }
  })

  it('o sync seguinte não troca a capa guardada pelo link do Instagram nem baixa de novo', async () => {
    const s = await scenario()
    await ingestAccount(fakeDeps(), { accountId: s.accountId, companyId: s.companyId, jobId: s.jobId })
    const before = await postsOf(s.companyId, s.accountId)

    const again = fakeDeps()
    const job2 = await newJob(s, s.accountId)
    await ingestAccount(again, { accountId: s.accountId, companyId: s.companyId, jobId: job2 })

    const after = await postsOf(s.companyId, s.accountId)
    expect(after.map((p) => p.thumbnailUrl).sort()).toEqual(before.map((p) => p.thumbnailUrl).sort())
    expect(again.avatars.puts.filter((x) => x.bucket === THUMB_BUCKET)).toEqual([])
  })

  it('falha no download não derruba a coleta: o post fica com o link de origem', async () => {
    const s = await scenario()
    const deps = fakeDeps({ avatars: fakeAvatars({ failDownload: true }) })
    await ingestAccount(deps, { accountId: s.accountId, companyId: s.companyId, jobId: s.jobId })

    const posts = await postsOf(s.companyId, s.accountId)
    const byExternal = new Map(fixturePosts().map((p) => [p.externalId, p.thumbnailUrl]))
    expect(posts.length).toBeGreaterThan(0)
    for (const p of posts) expect(p.thumbnailUrl).toBe(byExternal.get(p.externalId))
    expect(deps.avatars.puts.filter((x) => x.bucket === THUMB_BUCKET)).toEqual([])
  })
})
