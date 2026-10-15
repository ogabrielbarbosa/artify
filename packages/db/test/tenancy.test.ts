import { sql as dsql, eq } from 'drizzle-orm'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, schema, withUser, type Sql } from '../src/index.js'
import {
  adminSql,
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
      expect(inside[0]!.r).toBe('authenticated')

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

  it('authenticated e anon não têm TRUNCATE/REFERENCES/TRIGGER em public (nem em tabela nova)', async () => {
    const offending = (tx: Sql | postgres.TransactionSql) => tx<{ rel: string; role: string; priv: string }[]>`
      select c.relname as rel, r.role, p.priv
      from pg_class c
      cross join (values ('authenticated'), ('anon')) r(role)
      cross join (values ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(priv)
      where c.relnamespace = 'public'::regnamespace
        and c.relkind in ('r', 'p', 'v', 'm', 'f')
        and has_table_privilege(r.role, c.oid, p.priv)
    `
    expect(await offending(adminSql)).toEqual([])

    // Tabela criada agora (como as migrations futuras) herda os default privileges.
    const ROLLBACK = new Error('rollback')
    await expect(
      adminSql.begin(async (tx) => {
        await tx`create table public.__acl_probe (id int)`
        expect(await offending(tx)).toEqual([])
        throw ROLLBACK
      }),
    ).rejects.toBe(ROLLBACK)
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
