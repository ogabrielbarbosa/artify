import { and, eq } from 'drizzle-orm'
import { createServiceDb, schema } from '@repo/db'
import { createTestUser, creatorFor } from '@repo/db/testing'
import { createJob, type JobKind } from '../src/store/jobs.js'
import { testSql } from './fakes.js'

export const db = () => createServiceDb(testSql())

export const created: string[] = []

export async function newCompany() {
  const u = await createTestUser()
  created.push(u.userId)
  return u
}

export async function insertAccount(
  u: { userId: string; companyId: string },
  a: {
    handle?: string
    kind?: 'own' | 'rival' | 'reference'
    status?: 'active' | 'not_found' | 'paused'
    platform?: 'instagram' | 'linkedin'
  } = {},
): Promise<string> {
  const kind = a.kind ?? 'own'
  const [row] = await db()
    .insert(schema.account)
    .values({
      companyId: u.companyId,
      creatorId: await creatorFor(u.companyId, kind),
      kind,
      platform: a.platform ?? 'instagram',
      handle: a.handle ?? 'ogabarbosa',
      status: a.status ?? 'active',
      origin: 'web',
      createdBy: u.userId,
    })
    .returning({ id: schema.account.id })
  return row!.id
}

export function newJob(u: { userId: string; companyId: string }, accountId: string, kind: JobKind = 'ingest_account') {
  return createJob(testSql(), {
    companyId: u.companyId,
    kind,
    accountId,
    origin: 'web',
    originDetail: null,
    createdBy: u.userId,
  })
}

export async function getJob(id: string) {
  const [row] = await db().select().from(schema.job).where(eq(schema.job.id, id))
  return row!
}

export async function getAccount(id: string) {
  const [row] = await db().select().from(schema.account).where(eq(schema.account.id, id))
  return row!
}

export function postsOf(companyId: string, accountId: string) {
  return db()
    .select()
    .from(schema.post)
    .where(and(eq(schema.post.companyId, companyId), eq(schema.post.accountId, accountId)))
}

export function snapshotsOf(postId: string) {
  return db().select().from(schema.postSnapshot).where(eq(schema.postSnapshot.postId, postId))
}
