import { and, asc, eq, sql as dsql } from 'drizzle-orm'
import { schema, withUser, type Sql } from '@repo/db'
import { Hono } from 'hono'
import type { AppEnv } from '../app.js'

export function meRoutes(sql: Sql) {
  return new Hono<AppEnv>().get('/', async (c) => {
    const ctx = c.get('ctx')
    const body = await withUser(sql, ctx.userId, async (tx) => {
      const [user] = await tx
        .select({
          id: schema.profile.id,
          email: schema.profile.email,
          name: schema.profile.name,
          isPlatformAdmin: schema.profile.isPlatformAdmin,
        })
        .from(schema.profile)
        .where(eq(schema.profile.id, ctx.userId))

      const [company] = await tx
        .select({ id: schema.company.id, name: schema.company.name, niche: schema.company.niche })
        .from(schema.company)
        .where(eq(schema.company.id, ctx.companyId))

      // A RLS deixa o superadmin ver todas as linhas: filtra pelo próprio perfil.
      const companies = await tx
        .select({ id: schema.company.id, name: schema.company.name, role: schema.companyUser.role })
        .from(schema.companyUser)
        .innerJoin(schema.company, eq(schema.company.id, schema.companyUser.companyId))
        .where(eq(schema.companyUser.profileId, ctx.userId))
        .orderBy(asc(schema.company.name))

      // Sem conta própria o web manda para o onboarding.
      const [ownAccount] = await tx
        .select({ id: schema.account.id, handle: schema.account.handle, status: schema.account.status })
        .from(schema.account)
        .where(and(eq(schema.account.companyId, ctx.companyId), eq(schema.account.kind, 'own')))
        .orderBy(asc(schema.account.createdAt), asc(schema.account.id))
        .limit(1)

      // LinkedIn conectado antes de achar o perfil: ainda sem conta própria, mas já passou do onboarding.
      const conns = (await tx.execute(dsql`
        select 1 from public.platform_connection_public
        where company_id = ${ctx.companyId} and status = 'active' limit 1`)) as unknown as unknown[]

      return {
        user,
        company,
        actingAsAdmin: ctx.actingAsAdmin,
        companies,
        ownAccount: ownAccount ?? null,
        hasConnection: conns.length > 0,
      }
    })
    // resolveRequestContext acabou de ver as duas linhas; sumir aqui é corrida, não regra.
    if (!body.user || !body.company) throw new Error('me: profile ou company sumiu')
    return c.json(body)
  })
}
