import { sql as dsql, eq } from 'drizzle-orm'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServiceDb, createSql, schema, withUser, type Sql } from '../src/index.js'
import {
  adminSql,
  asAuthenticated,
  createTestUser,
  databaseUrl,
  deleteTestUsers,
  makePlatformAdmin,
} from '../src/testing.js'

type TestUser = { userId: string; companyId: string }

let sql: Sql
let a: TestUser
let b: TestUser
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

async function newUser(opts?: { companyName?: string; name?: string }) {
  const u = await createTestUser(opts)
  created.push(u.userId)
  return u
}

beforeAll(async () => {
  sql = createSql(databaseUrl)
  a = await newUser({ companyName: 'Company A', name: 'Ana' })
  b = await newUser({ companyName: 'Company B', name: 'Bruno' })
})

afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('cadastro', () => {
  it('cadastro cria profile, company e owner', async () => {
    const { userId, companyId } = await newUser({ companyName: 'Estúdio A', name: 'Fulana' })
    const [c] = await adminSql`select name from company where id = ${companyId}`
    expect(c!.name).toBe('Estúdio A')
    const [cu] = await adminSql`select role from company_user where company_id = ${companyId} and profile_id = ${userId}`
    expect(cu!.role).toBe('owner')
    const [p] = await adminSql`select name, email, is_platform_admin from profile where id = ${userId}`
    expect(p!.name).toBe('Fulana')
    expect(p!.email).toMatch(/@teste\.dev$/)
    expect(p!.is_platform_admin).toBe(false)
  })

  it('sem company_name, usa a parte local do e-mail', async () => {
    const { companyId } = await newUser()
    const [c] = await adminSql`select name from company where id = ${companyId}`
    expect(c!.name).toMatch(/^fulano-/)
  })
})

describe('isolamento', () => {
  it('usuário A não vê company nem membros de B', async () => {
    const companies = await withUser(sql, a.userId, (tx) => tx.select().from(schema.company))
    expect(companies.map((c) => c.id)).toEqual([a.companyId])

    const members = await withUser(sql, a.userId, (tx) => tx.select().from(schema.companyUser))
    expect(members.length).toBeGreaterThan(0)
    expect(members.every((m) => m.companyId === a.companyId)).toBe(true)
  })

  it('superadmin vê todas as companies', async () => {
    const x = await newUser({ companyName: 'Company X' })
    await makePlatformAdmin(x.userId)
    const companies = await withUser(sql, x.userId, (tx) => tx.select().from(schema.company))
    const ids = companies.map((c) => c.id)
    expect(ids).toContain(a.companyId)
    expect(ids).toContain(b.companyId)
    expect(ids).toContain(x.companyId)
  })

  it('usuário não consegue se promover a superadmin', async () => {
    const msg = await pgErrorOf(
      withUser(sql, a.userId, (tx) =>
        tx.update(schema.profile).set({ isPlatformAdmin: true }).where(eq(schema.profile.id, a.userId)),
      ),
    )
    expect(msg).toMatch(/permission denied/)
    const [p] = await adminSql`select is_platform_admin from profile where id = ${a.userId}`
    expect(p!.is_platform_admin).toBe(false)
  })

  it('usuário não consegue se adicionar a outra company', async () => {
    const msg = await pgErrorOf(
      withUser(sql, a.userId, (tx) =>
        tx.insert(schema.companyUser).values({ companyId: b.companyId, profileId: a.userId, role: 'owner' }),
      ),
    )
    expect(msg).toMatch(/permission denied/)
    const rows = await adminSql`select 1 from company_user where company_id = ${b.companyId} and profile_id = ${a.userId}`
    expect(rows).toHaveLength(0)
  })

  it('log_admin_access recusa quem não é admin', async () => {
    const msg = await pgErrorOf(
      withUser(sql, a.userId, (tx) => tx.execute(dsql`select public.log_admin_access(${b.companyId}::uuid, 'x')`)),
    )
    expect(msg).toMatch(/apenas platform admin/)
    const rows = await adminSql`select 1 from admin_access_log where company_id = ${b.companyId}`
    expect(rows).toHaveLength(0)
  })

  it('claims não vazam para a próxima transação', async () => {
    // max: 1 garante que a consulta seguinte usa a mesma conexão da transação.
    const single = postgres(databaseUrl, { max: 1 })
    try {
      const inside = await withUser(single, a.userId, (tx) =>
        tx.execute<{ c: string; r: string }>(
          `select current_setting('request.jwt.claims', true) as c, current_user as r`,
        ),
      )
      expect(JSON.parse(inside[0]!.c).sub).toBe(a.userId)
      expect(inside[0]!.r).toBe('app_user')

      await withUser(single, a.userId, async (tx) => tx.select().from(schema.company))
      const rows = await single`select current_setting('request.jwt.claims', true) as c, current_user as r`
      expect(rows[0]!.c ?? '').toBe('')
      expect(rows[0]!.r).toBe('postgres')
    } finally {
      await single.end()
    }
  })

  it('claims não vazam depois de rollback', async () => {
    const single = postgres(databaseUrl, { max: 1 })
    try {
      await expect(
        withUser(single, a.userId, async (tx) => {
          await tx.select().from(schema.company)
          throw new Error('falha no meio')
        }),
      ).rejects.toThrow('falha no meio')
      const rows = await single`select current_setting('request.jwt.claims', true) as c, current_user as r`
      expect(rows[0]!.c ?? '').toBe('')
      expect(rows[0]!.r).toBe('postgres')
    } finally {
      await single.end()
    }
  })

  it('privilégios em public: authenticated/anon só leem; app_user sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN (nem em tabela nova)', async () => {
    const offending = (tx: Sql | postgres.TransactionSql) => tx<{ rel: string; role: string; priv: string }[]>`
      select c.relname as rel, r.role, p.priv
      from pg_class c
      cross join (values ('authenticated'), ('anon'), ('app_user')) r(role)
      cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER'), ('MAINTAIN')) p(priv)
      where c.relnamespace = 'public'::regnamespace
        and c.relkind in ('r', 'p', 'v', 'm', 'f')
        and (r.role <> 'app_user' or p.priv in ('TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'))
        and (
          has_table_privilege(r.role, c.oid, p.priv)
          or (p.priv in ('INSERT', 'UPDATE', 'REFERENCES') and has_any_column_privilege(r.role, c.oid, p.priv))
        )
    `
    expect(await offending(adminSql)).toEqual([])

    // Tabela criada agora (como as migrations futuras) herda os default privileges:
    // ninguém escreve nela sem grant explícito.
    const ROLLBACK = new Error('rollback')
    await expect(
      adminSql.begin(async (tx) => {
        await tx`create table public.__acl_probe (id int)`
        expect(await offending(tx)).toEqual([])
        const [w] = await tx<{ n: number }[]>`
          select count(*)::int as n
          from (values ('app_user')) r(role)
          cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) p(priv)
          where has_table_privilege(r.role, 'public.__acl_probe', p.priv)`
        expect(w!.n).toBe(0)
        throw ROLLBACK
      }),
    ).rejects.toBe(ROLLBACK)
  })

  it('app_user não faz login e só postgres assume o papel (PostgREST não)', async () => {
    const [r] = await adminSql<{ login: boolean; inherit: boolean; postgres: boolean; authenticator: boolean }[]>`
      select rolcanlogin as login, rolinherit as inherit,
             pg_has_role('postgres', 'app_user', 'set') as postgres,
             pg_has_role('authenticator', 'app_user', 'member') as authenticator
      from pg_roles where rolname = 'app_user'`
    expect(r).toEqual({ login: false, inherit: false, postgres: true, authenticator: false })
  })

  it('anon não lê company', async () => {
    await expect(
      sql.begin(async (tx) => {
        await tx`select set_config('role', 'anon', true)`
        return tx`select * from company`
      }),
    ).rejects.toThrow(/permission denied/)
    await expect(
      sql.begin(async (tx) => {
        await tx`select set_config('role', 'anon', true)`
        return tx`select * from public.current_company_ids()`
      }),
    ).rejects.toThrow(/permission denied/)
  })
})

describe('papéis: web lê, core escreve', () => {
  it('authenticated (PostgREST) lê a própria company', async () => {
    const rows = await asAuthenticated(sql, a.userId, (tx) => tx`select id from company`)
    expect(rows.map((r) => r.id)).toEqual([a.companyId])
  })

  it('authenticated (PostgREST) não altera company nem profile', async () => {
    const company = await pgErrorOf(
      asAuthenticated(sql, a.userId, (tx) => tx`update company set name = 'x' where id = ${a.companyId}`),
    )
    expect(company).toMatch(/permission denied/)
    const profile = await pgErrorOf(
      asAuthenticated(sql, a.userId, (tx) => tx`update profile set name = 'x' where id = ${a.userId}`),
    )
    expect(profile).toMatch(/permission denied/)
  })

  it('authenticated (PostgREST) não chama log_admin_access', async () => {
    const msg = await pgErrorOf(
      asAuthenticated(sql, a.userId, (tx) => tx`select public.log_admin_access(${b.companyId}::uuid, 'x')`),
    )
    expect(msg).toMatch(/permission denied for function/)
  })

  it('withUser (app_user) altera company e o próprio profile', async () => {
    const c = await newUser({ companyName: 'Antes', name: 'Antes' })
    await withUser(sql, c.userId, async (tx) => {
      await tx.update(schema.company).set({ name: 'Depois', niche: 'fitness' }).where(eq(schema.company.id, c.companyId))
      await tx.update(schema.profile).set({ name: 'Depois' }).where(eq(schema.profile.id, c.userId))
    })
    const [co] = await adminSql`select name, niche from company where id = ${c.companyId}`
    expect(co).toEqual({ name: 'Depois', niche: 'fitness' })
    const [p] = await adminSql`select name from profile where id = ${c.userId}`
    expect(p!.name).toBe('Depois')
  })

  it('withUser (app_user) não altera profile de outro usuário', async () => {
    const rows = await withUser(sql, a.userId, (tx) =>
      tx.update(schema.profile).set({ name: 'invasor' }).where(eq(schema.profile.id, b.userId)).returning(),
    )
    expect(rows).toHaveLength(0)
  })
})

describe('pipeline_card: pesquisa e card de origem', () => {
  async function newCard(title: string, parentId?: string) {
    const [r] = await adminSql<{ id: string }[]>`
      insert into pipeline_card (company_id, title, parent_card_id, origin)
      values (${a.companyId}, ${title}, ${parentId ?? null}, 'api') returning id`
    return r!.id
  }

  it('app_user atualiza research e parent_card_id; authenticated não', async () => {
    const parent = await newCard('pai')
    const child = await newCard('filho')
    await withUser(sql, a.userId, (tx) =>
      tx.execute(dsql`update pipeline_card set research = 'x', parent_card_id = ${parent} where id = ${child}`),
    )
    const [row] = await adminSql`select research, parent_card_id from pipeline_card where id = ${child}`
    expect(row).toEqual({ research: 'x', parent_card_id: parent })
    const msg = await pgErrorOf(
      asAuthenticated(sql, a.userId, (tx) => tx`update pipeline_card set research = 'y' where id = ${child}`),
    )
    expect(msg).toMatch(/permission denied/)
  })

  it('apagar o pai zera parent_card_id do filho', async () => {
    const parent = await newCard('pai2')
    const child = await newCard('filho2', parent)
    await adminSql`delete from pipeline_card where id = ${parent}`
    const [row] = await adminSql`select parent_card_id, company_id from pipeline_card where id = ${child}`
    expect(row!.parent_card_id).toBeNull()
    expect(row!.company_id).toBe(a.companyId)
  })

  it('card não pode ser pai de si mesmo', async () => {
    const id = await newCard('solo')
    const msg = await pgErrorOf(adminSql`update pipeline_card set parent_card_id = id where id = ${id}`)
    expect(msg).toMatch(/pipeline_card_parent_not_self/)
  })
})

describe('createSql e createServiceDb', () => {
  it('createSql repassa opções do postgres.js (prepare, max)', async () => {
    const s = createSql(databaseUrl, { prepare: false, max: 1 })
    try {
      expect(s.options.prepare).toBe(false)
      expect(s.options.max).toBe(1)
      const companies = await withUser(s, a.userId, (tx) => tx.select().from(schema.company))
      expect(companies.map((c) => c.id)).toEqual([a.companyId])
    } finally {
      await s.end()
    }
  })

  it('createServiceDb ignora a RLS (conexão privilegiada, só jobs)', async () => {
    const ids = (await createServiceDb(sql).select({ id: schema.company.id }).from(schema.company)).map((c) => c.id)
    expect(ids).toContain(a.companyId)
    expect(ids).toContain(b.companyId)
  })
})

describe('Canva: canvas_style e colunas novas', () => {
  it('estilo da company A não aparece para B; B não apaga; authenticated não grava', async () => {
    const [st] = await withUser(sql, a.userId, (tx) =>
      tx
        .insert(schema.canvasStyle)
        .values({ companyId: a.companyId, name: 'Meu estilo', doc: { layouts: {} }, origin: 'web', createdBy: a.userId })
        .returning(),
    )
    expect(st!.name).toBe('Meu estilo')
    const seenByB = await withUser(sql, b.userId, (tx) => tx.select().from(schema.canvasStyle))
    expect(seenByB).toHaveLength(0)
    const removed = await withUser(sql, b.userId, (tx) => tx.delete(schema.canvasStyle).where(eq(schema.canvasStyle.id, st!.id)).returning())
    expect(removed).toHaveLength(0)
    const msg = await pgErrorOf(
      asAuthenticated(sql, a.userId, (tx) => tx`insert into canvas_style (company_id, name, doc, origin) values (${a.companyId}, 'x', '{}', 'web')`),
    )
    expect(msg).toMatch(/permission denied/)
  })

  it('app_user grava canvas no card e liga canvas_enabled; authenticated não', async () => {
    const [card] = await adminSql<{ id: string }[]>`
      insert into pipeline_card (company_id, title, platform, format, status, origin)
      values (${a.companyId}, 'C', 'instagram', 'carousel', 'idea', 'web') returning id`
    await withUser(sql, a.userId, async (tx) => {
      await tx.update(schema.pipelineCard).set({ canvas: { v: 1 }, canvasExport: { hash: 'h', at: 'x', count: 1 } }).where(eq(schema.pipelineCard.id, card!.id))
      await tx.update(schema.company).set({ canvasEnabled: true }).where(eq(schema.company.id, a.companyId))
    })
    const [row] = await adminSql`select canvas, canvas_export from pipeline_card where id = ${card!.id}`
    expect(row!.canvas).toEqual({ v: 1 })
    const [co] = await adminSql`select canvas_enabled from company where id = ${a.companyId}`
    expect(co!.canvas_enabled).toBe(true)
    const msg = await pgErrorOf(asAuthenticated(sql, a.userId, (tx) => tx`update pipeline_card set canvas = '{}' where id = ${card!.id}`))
    expect(msg).toMatch(/permission denied/)
    await adminSql`insert into card_activity (company_id, card_id, action, origin) values (${a.companyId}, ${card!.id}, 'canvas_set', 'mcp')`
  })
})
