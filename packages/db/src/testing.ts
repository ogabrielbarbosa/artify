// Helpers de teste: conexão superuser só para montar e desmontar cenários.
// Nunca importar isto em código de app.
import { randomUUID } from 'node:crypto'
import postgres from 'postgres'
import type { Sql } from './client.js'

export const databaseUrl =
  process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:55322/postgres'

// Os testes criam e apagam usuários com conexão superuser: nunca no banco da nuvem.
const testHost = (() => {
  try {
    return new URL(databaseUrl).hostname
  } catch {
    return null
  }
})()
if (testHost === null || !['127.0.0.1', 'localhost', '[::1]'].includes(testHost)) {
  throw new Error(
    `Testes só rodam no Supabase local: DATABASE_URL aponta para "${testHost ?? 'URL inválida'}".`,
  )
}

export const adminSql: Sql = postgres(databaseUrl, { onnotice: () => {} })

/** Insere direto em `auth.users`; o trigger de cadastro cria profile, company e owner. */
export async function createTestUser(
  opts: { companyName?: string; name?: string } = {},
): Promise<{ userId: string; companyId: string }> {
  const userId = randomUUID()
  const email = `fulano-${userId}@teste.dev`
  const meta: Record<string, string> = {}
  if (opts.companyName !== undefined) meta.company_name = opts.companyName
  if (opts.name !== undefined) meta.name = opts.name

  await adminSql`
    insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', ${userId}, 'authenticated', 'authenticated', ${email},
            ${adminSql.json(meta)}, '{}'::jsonb, now(), now())
  `
  const [row] = await adminSql<{ company_id: string }[]>`
    select company_id from public.company_user where profile_id = ${userId} and role = 'owner'
  `
  if (!row) throw new Error(`trigger de cadastro não criou company para ${userId}`)
  return { userId, companyId: row.company_id }
}

export async function makePlatformAdmin(userId: string): Promise<void> {
  await adminSql`update public.profile set is_platform_admin = true where id = ${userId}`
}

/** Apaga as companies de que os usuários são owner e depois os próprios usuários (cascata em profile). */
export async function deleteTestUsers(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await adminSql.begin(async (tx) => {
    await tx`
      delete from public.company where id in (
        select company_id from public.company_user where profile_id in ${tx(ids)} and role = 'owner'
      )
    `
    await tx`delete from auth.users where id in ${tx(ids)}`
  })
}

/**
 * Simula uma requisição do PostgREST (web/Realtime): claims do JWT + papel
 * `authenticated`, numa transação crua. Diferente de `withUser`, que roda como
 * `app_user`.
 */
export function asAuthenticated<T>(
  sql: Sql,
  userId: string,
  fn: (tx: postgres.TransactionSql) => Promise<T>,
): Promise<T> {
  const claims = JSON.stringify({ sub: userId, role: 'authenticated' })
  return sql.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${claims}, true)`
    await tx`select set_config('role', 'authenticated', true)`
    return fn(tx)
  }) as Promise<T>
}

/**
 * Creator da conta de teste: `reference` não tem (null); `own` reaproveita o creator próprio
 * da company (cria se faltar); `rival` cria um novo. Use no `creator_id` do insert em `account`.
 */
export async function creatorFor(
  companyId: string,
  kind: 'own' | 'rival' | 'reference',
  name = 'Pessoa de teste',
): Promise<string | null> {
  if (kind === 'reference') return null
  if (kind === 'own') {
    const [own] = await adminSql<{ id: string }[]>`
      select id from public.creator where company_id = ${companyId} and kind = 'own'`
    if (own) return own.id
  }
  const [row] = await adminSql<{ id: string }[]>`
    insert into public.creator (company_id, kind, display_name, origin)
    values (${companyId}, ${kind}, ${name}, 'web') returning id`
  return row!.id
}
