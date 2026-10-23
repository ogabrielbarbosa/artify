import { randomUUID } from 'node:crypto'
import {
  ActionError,
  ContextError,
  disconnectPlatform,
  linkOwnAccountForConnection,
  prepareConnection,
  resolveRequestContext,
  type ActionDeps,
} from '@repo/core'
import type { Platform, Sql } from '@repo/db'
import { redactSecrets } from '@repo/integrations'
import {
  completeConnection,
  ConnectionFlowError,
  disconnectByAppScopedUser,
  signConnectionState,
  signConnectionTicket,
  verifyConnectionState,
  verifyConnectionTicket,
  type ConnectionDeps,
} from '@repo/jobs'
import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { readBody } from '../http.js'
import { parseSignedRequest } from '../signed-request.js'

export const OAUTH_COOKIE = 'autorai_oauth'
export const OAUTH_COOKIE_PATH = '/v1/connections'
/** Volta do OAuth: lista fechada (B volta ao onboarding no passo certo). */
export const RETURN_TO = /^(\/conectar\/redes|\/onboarding(\?passo=\d{1,2})?)$/
const DEFAULT_RETURN_TO = '/conectar/redes'

/** Rotas públicas (sem JWT): o navegador chega aqui vindo da rede ou a Meta chama. */
export const PUBLIC_CONNECTION_PATHS = /^\/v1\/connections\/(instagram|linkedin)\/(authorize|callback)$|^\/v1\/connections\/instagram\/(deauthorize|data-deletion)$/

export type OAuthHttpDeps = {
  connections: ConnectionDeps
  /** Redirect cadastrado em cada rede; a origem dele é a URL pública desta api. */
  redirectUris: Partial<Record<Platform, string>>
  /** App secret da Meta, para validar o `signed_request`. */
  metaAppSecret: string | null
}

const PlatformParam = z.enum(['instagram', 'linkedin'])
const StartBody = z.object({ returnTo: z.string().regex(RETURN_TO).optional() })

const oauthOf = (o: OAuthHttpDeps | undefined, p: Platform) => (p === 'instagram' ? o?.connections.instagram : o?.connections.linkedin)

const isLocal = (c: Context) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(c.req.url).hostname)

/** Monta a volta para o web: `<origem><caminho>` + `rede`, `resultado` e `motivo`. */
function backTo(origin: string, path: string, platform: Platform, motivo?: string): string {
  const u = new URL(path, origin)
  u.searchParams.set('rede', platform)
  u.searchParams.set('resultado', motivo ? 'erro' : 'ok')
  if (motivo) u.searchParams.set('motivo', motivo)
  return u.href
}

export function connectionRoutes(a: {
  sql: Sql
  actions: ActionDeps
  oauth: OAuthHttpDeps | undefined
  webOrigins: string[]
  media: boolean
}) {
  const app = new Hono<AppEnv>()
  const firstWeb = a.webOrigins[0]!
  const now = () => a.oauth?.connections.now() ?? new Date()

  app.get('/connections/availability', (c) =>
    c.json({
      instagram: Boolean(a.oauth?.connections.instagram),
      linkedin: Boolean(a.oauth?.connections.linkedin),
      media: a.media,
    }),
  )

  app.post('/connections/:platform/start', async (c) => {
    const parsed = PlatformParam.safeParse(c.req.param('platform'))
    if (!parsed.success) return c.json({ error: 'not_found' }, 404)
    const platform = parsed.data
    const body = c.req.header('content-type')?.includes('json') ? await readBody(c, StartBody) : {}
    if (body === null) return c.json({ error: 'invalid_body' }, 400)
    const redirect = a.oauth?.redirectUris[platform]
    if (!oauthOf(a.oauth, platform) || !redirect) return c.json({ error: 'not_configured' }, 503)
    const ctx = c.get('ctx')
    await prepareConnection(a.actions, ctx, platform)
    const origin = c.req.header('origin')
    const r = origin && a.webOrigins.includes(origin) ? origin : firstWeb
    const ticket = signConnectionTicket(
      { p: platform, c: ctx.companyId, u: ctx.userId, r, t: body.returnTo ?? DEFAULT_RETURN_TO },
      now(),
    )
    const authorizeUrl = `${new URL(redirect).origin}/v1/connections/${platform}/authorize?ticket=${encodeURIComponent(ticket)}`
    return c.json({ authorizeUrl }, 201)
  })

  app.get('/connections/:platform/authorize', (c) => {
    const parsed = PlatformParam.safeParse(c.req.param('platform'))
    if (!parsed.success) return c.json({ error: 'not_found' }, 404)
    const platform = parsed.data
    const oauth = oauthOf(a.oauth, platform)
    if (!oauth) return c.redirect(backTo(firstWeb, DEFAULT_RETURN_TO, platform, 'not_configured'), 302)
    let ticket
    try {
      ticket = verifyConnectionTicket(c.req.query('ticket') ?? '', platform, now())
    } catch {
      return c.redirect(backTo(firstWeb, DEFAULT_RETURN_TO, platform, 'state_invalid'), 302)
    }
    setCookie(c, OAUTH_COOKIE, ticket.n, {
      httpOnly: true,
      secure: !isLocal(c),
      sameSite: 'Lax',
      path: OAUTH_COOKIE_PATH,
      maxAge: 600,
    })
    return c.redirect(oauth.oauth.authorizeUrl(signConnectionState(ticket, now())), 302)
  })

  app.get('/connections/:platform/callback', async (c) => {
    const parsed = PlatformParam.safeParse(c.req.param('platform'))
    if (!parsed.success) return c.json({ error: 'not_found' }, 404)
    const platform = parsed.data
    const cookie = getCookie(c, OAUTH_COOKIE)
    deleteCookie(c, OAUTH_COOKIE, { path: OAUTH_COOKIE_PATH, secure: !isLocal(c) })
    let state
    try {
      state = verifyConnectionState(c.req.query('state') ?? '', platform, cookie, now())
    } catch {
      return c.redirect(backTo(firstWeb, DEFAULT_RETURN_TO, platform, 'state_invalid'), 302)
    }
    const back = (motivo?: string) => c.redirect(backTo(state.r, state.t, platform, motivo), 302)
    if (c.req.query('error')) return back('access_denied')
    const code = c.req.query('code')
    if (!code) return back('access_denied')
    if (!a.oauth) return back('not_configured')

    try {
      const ctx = await resolveRequestContext(a.sql, {
        userId: state.u,
        requestedCompanyId: state.c,
        action: `connect_${platform}`,
        origin: 'web',
        originDetail: `${platform}_oauth`,
      })
      await completeConnection(a.oauth.connections, {
        platform,
        companyId: ctx.companyId,
        userId: ctx.userId,
        code,
        resolveAccount: (identity) => linkOwnAccountForConnection(a.actions, ctx, identity),
      })
      return back()
    } catch (err) {
      if (err instanceof ContextError) return back('forbidden')
      if (err instanceof ActionError) {
        const known = ['account_mismatch', 'own_account_required', 'forbidden', 'not_configured']
        return back(known.includes(err.code) ? err.code : 'internal')
      }
      if (err instanceof ConnectionFlowError) return back(err.code === 'missing_scopes' ? 'exchange_failed' : err.code)
      console.error('callback da conexão:', redactSecrets(err instanceof Error ? `${err.name}: ${err.message}` : String(err)))
      return back('internal')
    }
  })

  app.delete('/connections/:platform', async (c) => {
    const parsed = PlatformParam.safeParse(c.req.param('platform'))
    if (!parsed.success) return c.json({ error: 'not_found' }, 404)
    return c.json(await disconnectPlatform(a.actions, c.get('ctx'), parsed.data))
  })

  async function signedUser(c: Context): Promise<string | null> {
    if (!a.oauth?.metaAppSecret) return null
    let signed: unknown
    try {
      signed = (await c.req.parseBody()).signed_request
    } catch {
      return null
    }
    if (typeof signed !== 'string') return null
    return parseSignedRequest(signed, a.oauth.metaAppSecret)?.user_id ?? null
  }

  app.post('/connections/instagram/deauthorize', async (c) => {
    if (!a.oauth?.metaAppSecret) return c.json({ error: 'not_configured' }, 503)
    const userId = await signedUser(c)
    if (!userId) return c.json({ error: 'invalid_body' }, 400)
    await disconnectByAppScopedUser(a.sql, { appScopedUserId: userId, reason: 'provider' })
    return c.json({ ok: true })
  })

  app.post('/connections/instagram/data-deletion', async (c) => {
    if (!a.oauth?.metaAppSecret) return c.json({ error: 'not_configured' }, 503)
    const userId = await signedUser(c)
    if (!userId) return c.json({ error: 'invalid_body' }, 400)
    await disconnectByAppScopedUser(a.sql, { appScopedUserId: userId, reason: 'data_deletion' })
    return c.json({ url: `${firstWeb}/conectar/redes`, confirmation_code: randomUUID() })
  })

  return app
}
