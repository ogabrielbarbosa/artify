import { sql as dsql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, withUser, type Sql } from '../src/index.js'
import { adminSql, asAuthenticated, createTestUser, creatorFor, databaseUrl, deleteTestUsers } from '../src/testing.js'

type TestUser = { userId: string; companyId: string }
type Seeded = TestUser & { accountId: string; postId: string; subredditId: string; redditPostId: string }

const ALL = [
  'account',
  'account_snapshot',
  'post',
  'post_snapshot',
  'post_analysis',
  'subreddit',
  'reddit_post',
  'pipeline_card',
  'job',
  'mcp_audit_log',
]
const USER_WRITABLE = ['account', 'subreddit', 'pipeline_card']
// mcp_audit_log: o app_user insere (só para si), coberto em mcp.test.ts.
const WORKER_ONLY = ALL.filter((t) => !USER_WRITABLE.includes(t) && t !== 'mcp_audit_log')

let sql: Sql
let a: Seeded
let b: Seeded
const created: string[] = []

/** Mensagem do erro do Postgres; o drizzle embrulha o erro original em `cause`. */
async function pgErrorOf(p: Promise<unknown>): Promise<string> {
  try {
    await p
  } catch (e) {
    const err = e as Error & { cause?: Error }
    return err.cause?.message ?? err.message
  }
  throw new Error('esperava erro, mas a consulta passou')
}

/** Uma linha em cada tabela de domínio para a company do usuário, pela conexão superuser. */
async function seed(u: TestUser, tag: string): Promise<Seeded> {
  const c = u.companyId
  const [job] = await adminSql`
    insert into job (company_id, kind, origin, created_by)
    values (${c}, 'ingest_account', 'web', ${u.userId}) returning id`
  const ownCreator = await creatorFor(c, 'own')
  rivalCreatorOf[c] = (await creatorFor(c, 'rival'))!
  const [account] = await adminSql`
    insert into account (company_id, creator_id, kind, platform, handle, origin, created_by)
    values (${c}, ${ownCreator}, 'own', 'instagram', ${`perfil_${tag}`}, 'web', ${u.userId}) returning id`
  await adminSql`
    insert into account_snapshot (company_id, account_id, captured_at, followers)
    values (${c}, ${account!.id}, now(), 100)`
  const [post] = await adminSql`
    insert into post (company_id, account_id, platform, external_id, format, first_job_id)
    values (${c}, ${account!.id}, 'instagram', ${`post_${tag}`}, 'reel', ${job!.id}) returning id`
  await adminSql`
    insert into post_snapshot (company_id, post_id, captured_at, views)
    values (${c}, ${post!.id}, now(), 1000)`
  await adminSql`
    insert into post_analysis (company_id, post_id, model, topic)
    values (${c}, ${post!.id}, 'gemini-teste', 'tema')`
  const [subreddit] = await adminSql`
    insert into subreddit (company_id, name, origin, created_by)
    values (${c}, ${`sub_${tag}`}, 'web', ${u.userId}) returning id`
  const [redditPost] = await adminSql`
    insert into reddit_post (company_id, subreddit_id, external_id, title)
    values (${c}, ${subreddit!.id}, ${`rp_${tag}`}, 'título') returning id`
  await adminSql`
    insert into pipeline_card (company_id, title, source_type, source_post_id, origin, created_by)
    values (${c}, 'ideia', 'own', ${post!.id}, 'web', ${u.userId})`
  await adminSql`
    insert into mcp_audit_log (company_id, profile_id, tool)
    values (${c}, ${u.userId}, 'list_posts')`
  return {
    ...u,
    accountId: account!.id,
    postId: post!.id,
    subredditId: subreddit!.id,
    redditPostId: redditPost!.id,
  }
}

/** Creator rival de cada company seedada, para o insert de `account`. */
const rivalCreatorOf: Record<string, string> = {}

/** Insert válido em cada tabela que o usuário escreve, com a company indicada. */
function userInsert(table: string, companyId: string, userId: string) {
  switch (table) {
    case 'account':
      return dsql`insert into account (company_id, creator_id, kind, platform, handle, origin, created_by)
        values (${companyId}, ${rivalCreatorOf[companyId]}, 'rival', 'instagram', 'rival_x', 'web', ${userId})`
    case 'subreddit':
      return dsql`insert into subreddit (company_id, name, origin, created_by)
        values (${companyId}, 'sub_x', 'web', ${userId})`
    case 'pipeline_card':
      return dsql`insert into pipeline_card (company_id, title, origin, created_by)
        values (${companyId}, 'card x', 'web', ${userId})`
    default:
      throw new Error(`sem insert para ${table}`)
  }
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  const ua = await createTestUser({ companyName: 'Domínio A' })
  const ub = await createTestUser({ companyName: 'Domínio B' })
  created.push(ua.userId, ub.userId)
  a = await seed(ua, `a_${ua.userId.slice(0, 8)}`)
  b = await seed(ub, `b_${ub.userId.slice(0, 8)}`)
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('RLS do domínio', () => {
  it.each(ALL)('%s: A só enxerga linhas de A', async (table) => {
    const rows = await withUser(sql, a.userId, (tx) =>
      tx.execute<{ company_id: string }>(dsql`select company_id from ${dsql.identifier(table)}`),
    )
    expect(rows.length).toBeGreaterThanOrEqual(1)
    expect(rows.every((r) => r.company_id === a.companyId)).toBe(true)
  })

  it.each(USER_WRITABLE)('%s: A não insere com company_id de B', async (table) => {
    const msg = await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(userInsert(table, b.companyId, a.userId))))
    expect(msg).toMatch(/violates row-level security/)
  })

  it.each(USER_WRITABLE)('%s: A insere na própria company', async (table) => {
    const rows = await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`${userInsert(table, a.companyId, a.userId)} returning company_id`),
    )
    expect(rows.map((r) => r.company_id)).toEqual([a.companyId])
  })

  it.each(USER_WRITABLE)('%s: A não grava created_by de outro usuário', async (table) => {
    const msg = await pgErrorOf(withUser(sql, a.userId, (tx) => tx.execute(userInsert(table, a.companyId, b.userId))))
    expect(msg).toMatch(/violates row-level security/)
  })

  it('outro membro da company edita card criado por A', async () => {
    const a2 = await createTestUser({ companyName: 'Própria de A2' })
    created.push(a2.userId)
    await adminSql`insert into company_user (company_id, profile_id, role) values (${a.companyId}, ${a2.userId}, 'member')`
    const [card] = await adminSql`
      insert into pipeline_card (company_id, title, origin, created_by)
      values (${a.companyId}, 'de A', 'web', ${a.userId}) returning id`
    const rows = await withUser(sql, a2.userId, (tx) =>
      tx.execute<{ title: string; created_by: string }>(
        dsql`update pipeline_card set title = 'editado por A2' where id = ${card!.id} returning title, created_by`,
      ),
    )
    expect(rows.map((r) => [r.title, r.created_by])).toEqual([['editado por A2', a.userId]])
  })

  it.each(USER_WRITABLE.flatMap((t) => ['created_by', 'origin', 'origin_detail', 'company_id'].map((c) => [t, c])))(
    '%s.%s é imutável para app_user',
    async (table, column) => {
      const value = { created_by: a.userId, origin: 'mcp', origin_detail: 'x', company_id: a.companyId }[column]
      const msg = await pgErrorOf(
        withUser(sql, a.userId, (tx) =>
          tx.execute(
            dsql`update ${dsql.identifier(table)} set ${dsql.identifier(column)} = ${value} where company_id = ${a.companyId}`,
          ),
        ),
      )
      expect(msg).toMatch(/permission denied/)
    },
  )

  it.each(WORKER_ONLY)('%s: app_user não escreve', async (table) => {
    const msg = await pgErrorOf(
      withUser(sql, a.userId, (tx) =>
        tx.execute(dsql`insert into ${dsql.identifier(table)} (company_id) values (${a.companyId})`),
      ),
    )
    expect(msg).toMatch(/permission denied/)
  })

  it('A não altera nem apaga linhas de B', async () => {
    const updated = await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`update account set status = 'paused' where company_id = ${b.companyId} returning id`),
    )
    expect(updated).toHaveLength(0)
    const deleted = await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`delete from subreddit where company_id = ${b.companyId} returning id`),
    )
    expect(deleted).toHaveLength(0)
    const [row] = await adminSql`select count(*)::int as n from subreddit where company_id = ${b.companyId}`
    expect(row!.n).toBe(1)
  })
})

describe('papéis: web lê, core escreve', () => {
  const editable: Record<string, string> = { account: 'handle', subreddit: 'name', pipeline_card: 'title' }

  it.each(ALL)('%s: authenticated (PostgREST) lê só linhas de A', async (table) => {
    const rows = await asAuthenticated(sql, a.userId, (tx) => tx`select company_id from ${tx(table)}`)
    expect(rows.length).toBeGreaterThanOrEqual(1)
    expect(rows.every((r) => r.company_id === a.companyId)).toBe(true)
  })

  it.each(USER_WRITABLE)('%s: authenticated (PostgREST) não insere, altera nem apaga', async (table) => {
    // Mesmo insert válido que o app_user faz em `userInsert`.
    const columns = { account: 'kind, handle', subreddit: 'name', pipeline_card: 'title' }[table]!
    const values = { account: "'rival', 'rival_pgrst'", subreddit: "'sub_pgrst'", pipeline_card: "'card pgrst'" }[table]!
    const insert = await pgErrorOf(
      asAuthenticated(sql, a.userId, (tx) =>
        tx.unsafe(
          `insert into ${table} (company_id, ${columns}, origin, created_by) values ($1, ${values}, 'web', $2)`,
          [a.companyId, a.userId],
        ),
      ),
    )
    expect(insert).toMatch(/permission denied/)
    const update = await pgErrorOf(
      asAuthenticated(
        sql,
        a.userId,
        (tx) => tx`update ${tx(table)} set ${tx(editable[table]!)} = 'x' where company_id = ${a.companyId}`,
      ),
    )
    expect(update).toMatch(/permission denied/)
    const del = await pgErrorOf(
      asAuthenticated(sql, a.userId, (tx) => tx`delete from ${tx(table)} where company_id = ${a.companyId}`),
    )
    expect(del).toMatch(/permission denied/)
    const [row] = await adminSql`select count(*)::int as n from ${adminSql(table)} where company_id = ${a.companyId}`
    expect(row!.n).toBeGreaterThanOrEqual(1)
  })

  it.each(['external_id', 'display_name', 'avatar_path', 'last_synced_at'])(
    'account.%s é do worker: app_user não altera',
    async (column) => {
      const value = column === 'last_synced_at' ? new Date().toISOString() : 'x'
      const msg = await pgErrorOf(
        withUser(sql, a.userId, (tx) =>
          tx.execute(dsql`update account set ${dsql.identifier(column)} = ${value} where id = ${a.accountId}`),
        ),
      )
      expect(msg).toMatch(/permission denied/)
    },
  )

  it('app_user pausa a conta (status editável)', async () => {
    const [acc] = await adminSql`
      insert into account (company_id, kind, platform, handle, origin)
      values (${a.companyId}, 'reference', 'instagram', ${`pausavel_${a.userId}`}, 'web') returning id`
    const rows = await withUser(sql, a.userId, (tx) =>
      tx.execute<{ status: string }>(dsql`update account set status = 'paused' where id = ${acc!.id} returning status`),
    )
    expect(rows.map((r) => r.status)).toEqual(['paused'])
  })
})

describe('integridade', () => {
  it('card não referencia post de outra company', async () => {
    const msg = await pgErrorOf(
      withUser(sql, a.userId, (tx) =>
        tx.execute(dsql`insert into pipeline_card (company_id, title, source_post_id, origin)
          values (${a.companyId}, 'roubado', ${b.postId}, 'web')`),
      ),
    )
    expect(msg).toMatch(/violates foreign key constraint/)
  })

  it('segunda conta own na mesma company é rejeitada', async () => {
    const ownCreatorId = await creatorFor(a.companyId, 'own')
    const msg = await pgErrorOf(
      withUser(sql, a.userId, (tx) =>
        tx.execute(dsql`insert into account (company_id, creator_id, kind, platform, handle, origin)
          values (${a.companyId}, ${ownCreatorId}, 'own', 'instagram', 'outra_own', 'web')`),
      ),
    )
    expect(msg).toMatch(/duplicate key value violates unique constraint/)
  })

  it('insert sem origin é rejeitado (not null)', async () => {
    const msg = await pgErrorOf(
      withUser(sql, a.userId, (tx) =>
        tx.execute(dsql`insert into subreddit (company_id, name) values (${a.companyId}, 'sem_origem')`),
      ),
    )
    expect(msg).toMatch(/null value in column "origin"/)
  })

  it('apagar um post não apaga o card nem tira o company_id dele', async () => {
    const [p] = await adminSql`
      insert into post (company_id, account_id, platform, external_id, format)
      values (${a.companyId}, ${a.accountId}, 'instagram', ${`tmp_${a.userId}`}, 'image') returning id`
    const [card] = await adminSql`
      insert into pipeline_card (company_id, title, source_post_id, published_post_id, origin)
      values (${a.companyId}, 'card tmp', ${p!.id}, ${p!.id}, 'web') returning id`
    await adminSql`delete from post where id = ${p!.id}`
    const [after] = await adminSql`
      select company_id, source_post_id, published_post_id from pipeline_card where id = ${card!.id}`
    expect(after).toEqual({ company_id: a.companyId, source_post_id: null, published_post_id: null })
    await adminSql`delete from pipeline_card where id = ${card!.id}`
  })

  it('card sem format nasce como reel', async () => {
    const [card] = await withUser(sql, a.userId, (tx) =>
      tx.execute<{ format: string }>(dsql`insert into pipeline_card (company_id, title, origin)
        values (${a.companyId}, 'sem formato', 'web') returning format`),
    )
    expect(card!.format).toBe('reel')
  })

  it('update em card avança updated_at', async () => {
    const [card] = await adminSql`
      insert into pipeline_card (company_id, title, origin, updated_at)
      values (${a.companyId}, 'antigo', 'web', now() - interval '1 hour') returning id, updated_at`
    await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`update pipeline_card set title = 'novo' where id = ${card!.id}`),
    )
    const [after] = await adminSql`select updated_at from pipeline_card where id = ${card!.id}`
    expect((after!.updated_at as Date).getTime()).toBeGreaterThan((card!.updated_at as Date).getTime())
    expect(Date.now() - (after!.updated_at as Date).getTime()).toBeLessThan(60_000)
  })

  // social_profile é o catálogo global: RLS ligada e nenhuma policy de propósito
  // (só o trigger e os workers, que ignoram a RLS, leem e escrevem).
  // D: `card_media_trash` (lixeira do Storage) só a rotina `card_media_cleanup` lê, pela conexão privilegiada.
  // E: comentário cru e estado da leitura são só dos workers.
  // Custos: os workers gravam e o superadmin lê pelas funções admin_usage_* (security definer).
  // Base de conhecimento: `knowledge_file_trash`, como a `card_media_trash`.
  const semPolicy = [
    'social_profile',
    'card_media_trash',
    'data_deletion_request',
    'audience_comment',
    'comment_media_state',
    'usage_event',
    'usage_price',
    'knowledge_file_trash',
  ]

  it('toda tabela de public tem RLS ligada e ao menos uma policy', async () => {
    const rows = await adminSql`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p')
        and (not c.relrowsecurity
          or (c.relname <> all (${semPolicy}) and not exists (select 1 from pg_policy p where p.polrelid = c.oid)))`
    expect(rows.map((r) => r.relname)).toEqual([])
  })

  it('tabelas sem policy de propósito continuam sem policy', async () => {
    const rows = await adminSql`
      select c.relname from pg_class c join pg_policy p on p.polrelid = c.oid
      where c.relnamespace = 'public'::regnamespace and c.relname = any (${semPolicy})`
    expect(rows.map((r) => r.relname)).toEqual([])
  })
})

describe('views', () => {
  it('toda view de public tem security_invoker = true e não há materialized view', async () => {
    const rows = await adminSql<{ relname: string; relkind: string }[]>`
      select c.relname, c.relkind from pg_class c
      where c.relnamespace = 'public'::regnamespace
        and (c.relkind = 'm'
          or (c.relkind = 'v' and not coalesce('security_invoker=true' = any (c.reloptions), false)))`
    expect(rows).toEqual([])
    const [views] = await adminSql<{ n: number }[]>`
      select count(*)::int as n from pg_class where relnamespace = 'public'::regnamespace and relkind = 'v'`
    expect(views!.n).toBeGreaterThanOrEqual(1)
  })
})
