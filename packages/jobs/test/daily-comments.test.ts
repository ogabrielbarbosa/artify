import { afterAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { COMMENTS_SCOPE } from '../src/config.js'
import { dailyComments } from '../src/handlers/daily.js'
import { useTestKeys } from './fakes-official.js'
import { endTestSql, fakeDeps } from './fakes.js'
import { created, insertAccount, newCompany } from './helpers.js'
import { insertConnection } from './publish-helpers.js'

useTestKeys()

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

let seq = 0
const ext = () => `1784555${Date.now()}${++seq}`

describe('dailyComments', () => {
  it('enfileira só as contas own do Instagram com conexão ativa e escopo; aplica a retenção', async () => {
    const ok = await newCompany()
    const okAcc = await insertAccount(ok)
    await insertConnection(ok, okAcc, 'instagram', { externalUserId: ext(), scopes: [COMMENTS_SCOPE] })

    const noScope = await newCompany()
    const noScopeAcc = await insertAccount(noScope)
    await insertConnection(noScope, noScopeAcc, 'instagram', { externalUserId: ext(), scopes: ['instagram_business_basic'] })

    const expired = await newCompany()
    const expiredAcc = await insertAccount(expired)
    await insertConnection(expired, expiredAcc, 'instagram', { externalUserId: ext(), scopes: [COMMENTS_SCOPE], status: 'expired' })

    const noConn = await newCompany()
    await insertAccount(noConn)

    const rival = await newCompany()
    const rivalAcc = await insertAccount(rival, { kind: 'rival', handle: 'rival_x' })
    await insertConnection(rival, rivalAcc, 'instagram', { externalUserId: ext(), scopes: [COMMENTS_SCOPE] })

    const li = await newCompany()
    const liAcc = await insertAccount(li, { platform: 'linkedin', handle: 'gabriel-li' })
    await insertConnection(li, liAcc, 'linkedin', { externalUserId: `li-${ext()}`, scopes: [COMMENTS_SCOPE] })

    const busy = await newCompany()
    const busyAcc = await insertAccount(busy)
    await insertConnection(busy, busyAcc, 'instagram', { externalUserId: ext(), scopes: [COMMENTS_SCOPE] })
    await adminSql`insert into job (company_id, kind, account_id, status, origin) values (${busy.companyId}, 'collect_comments', ${busyAcc}, 'queued', 'web')`

    const [c91] = await adminSql<{ id: string }[]>`
      insert into audience_comment (company_id, account_id, platform, external_id, media_id, text, author_hash, commented_at)
      values (${ok.companyId}, ${okAcc}, 'instagram', ${`old-${seq}`}, 'm', 'comentário antigo aqui', 'h', now() - interval '91 days')
      returning id`
    const [c89] = await adminSql<{ id: string }[]>`
      insert into audience_comment (company_id, account_id, platform, external_id, media_id, text, author_hash, commented_at)
      values (${ok.companyId}, ${okAcc}, 'instagram', ${`new-${seq}`}, 'm', 'comentário recente aqui', 'h', now() - interval '89 days')
      returning id`

    const deps = fakeDeps()
    await dailyComments(deps)
    const mine = new Set([ok, noScope, expired, noConn, rival, li, busy].map((u) => u.companyId))
    const sent = deps.enqueued.filter((e) => mine.has(e.data.companyId))
    expect(sent.map((e) => [e.queue, e.data.accountId])).toEqual([['collect_comments', okAcc]])
    const [job] = await adminSql`select origin, origin_detail from job where id = ${sent[0]!.data.jobId}`
    expect(job).toMatchObject({ origin: 'automation', origin_detail: 'daily_comments' })

    expect(await adminSql`select 1 from audience_comment where id = ${c91!.id}`).toHaveLength(0)
    expect(await adminSql`select 1 from audience_comment where id = ${c89!.id}`).toHaveLength(1)
  })

  it('uma conta que falha não impede as outras', async () => {
    const a = await newCompany()
    const accA = await insertAccount(a)
    await insertConnection(a, accA, 'instagram', { externalUserId: ext(), scopes: [COMMENTS_SCOPE] })
    const b = await newCompany()
    const accB = await insertAccount(b)
    await insertConnection(b, accB, 'instagram', { externalUserId: ext(), scopes: [COMMENTS_SCOPE] })
    const sent: string[] = []
    const deps = fakeDeps({
      enqueue: async (_q, data: any) => {
        if (data.accountId === accA) throw new Error('fila recusou')
        sent.push(data.accountId)
      },
    })
    await dailyComments(deps)
    expect(sent).toContain(accB)
  })
})
