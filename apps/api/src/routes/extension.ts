import { eq } from 'drizzle-orm'
import { schema, withUser, type Sql } from '@repo/db'
import { Hono } from 'hono'
import type { AppEnv, MagicLinkPort } from '../app.js'

/**
 * Extensão do navegador. Montado em `/v1`.
 *
 * `POST /extension/link`: o web logado pede um magic link de uso único do próprio usuário e entrega só o
 * `tokenHash` à extensão, que o troca por uma sessão nova (`verifyOtp`). A extensão não reaproveita a sessão
 * do web: com a rotação de refresh token, dois clientes renovando o mesmo token derrubariam um ao outro.
 */
export function extensionRoutes(sql: Sql, magicLink: MagicLinkPort | undefined) {
  return new Hono<AppEnv>().post('/extension/link', async (c) => {
    if (!magicLink) return c.json({ error: 'not_configured' }, 503)
    const ctx = c.get('ctx')
    const [profile] = await withUser(sql, ctx.userId, (tx) =>
      tx.select({ email: schema.profile.email }).from(schema.profile).where(eq(schema.profile.id, ctx.userId)),
    )
    if (!profile?.email) throw new Error('extension/link: perfil sem e-mail')
    let tokenHash: string
    try {
      ;({ tokenHash } = await magicLink(profile.email))
    } catch (err) {
      console.error('extension/link: o Auth recusou o link', err)
      return c.json({ error: 'link_failed' }, 502)
    }
    return c.json({ tokenHash, email: profile.email, companyId: ctx.companyId })
  })
}
