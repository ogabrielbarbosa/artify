import { randomUUID } from 'node:crypto'
import {
  ActionError,
  attachLinkedInProfile,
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
  getDataDeletion,
  OAuthStateError,
  recordDataDeletion,
  peekConnectionState,
  signConnectionState,
  verifyConnectionState,
  type ConnectionDeps,
} from '@repo/jobs'
import { Hono, type Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { readBody } from '../http.js'
import { parseSignedRequest } from '../signed-request.js'

/** Página do web que recebe a volta da rede e conclui com o JWT da pessoa. */
export const RETURN_PAGE = '/conexoes/retorno'
/**
 * Volta do OAuth: lista fechada (B volta ao onboarding no passo certo). F:
 * `/conectar/redes` fica aceito por um ciclo (web antigo e states em voo); o web
 * redireciona para `/conexoes`.
 */
export const RETURN_TO = /^(\/conexoes|\/conectar\/redes|\/onboarding(\?passo=\d{1,2})?)$/
const DEFAULT_RETURN_TO = '/conexoes'

/**
 * Rotas públicas (sem JWT): o callback da rede (que só repassa ao web, nunca
 * conclui) e as chamadas da Meta (deauthorize, exclusão de dados e o status dela).
 */
export const PUBLIC_CONNECTION_PATHS =
  /^\/v1\/connections\/(instagram|linkedin)\/callback$|^\/v1\/connections\/instagram\/(deauthorize|data-deletion)(\/[A-Za-z0-9-]+)?$/

export type OAuthHttpDeps = {
  connections: ConnectionDeps
  /** Redirect cadastrado em cada rede; a origem dele é a URL pública desta api. */
  redirectUris: Partial<Record<Platform, string>>
  /** App secret da Meta, para validar o `signed_request`. */
  metaAppSecret: string | null
}

const PlatformParam = z.enum(['instagram', 'linkedin'])
const StartBody = z.object({
  returnTo: z.string().regex(RETURN_TO).optional(),
  /** F — link do perfil do LinkedIn (sem conta própria, o handle vai no state). */
  profileUrl: z.string().max(300).optional(),
})
const ProfileBody = z.object({ handle: z.string().max(100).optional(), profileUrl: z.string().max(300).optional() })
const CompleteBody = z.object({ code: z.string().min(1).max(2000), state: z.string().min(1).max(4000), nonce: z.string().max(64).optional() })

/** Erro do `complete` → status HTTP. */
const COMPLETE_STATUS: Record<string, ContentfulStatusCode> = {
  state_invalid: 400,
  forbidden: 403,
  exchange_failed: 400,
  not_professional: 400,
  missing_scopes: 400,
  account_mismatch: 409,
  own_account_required: 409,
  account_in_use: 409,
  invalid_handle: 400,
  own_exists: 409,
  account_exists: 409,
  not_configured: 503,
  internal: 500,
}

const oauthOf = (o: OAuthHttpDeps | undefined, p: Platform) => (p === 'instagram' ? o?.connections.instagram : o?.connections.linkedin)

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
    const { handle } = await prepareConnection(a.actions, ctx, platform, body.profileUrl ? { profileUrl: body.profileUrl } : {})
    const origin = c.req.header('origin')
    const r = origin && a.webOrigins.includes(origin) ? origin : firstWeb
    const { state, nonce } = signConnectionState(
      { p: platform, c: ctx.companyId, u: ctx.userId, r, t: body.returnTo ?? DEFAULT_RETURN_TO, ...(handle ? { h: handle } : {}) },
      now(),
    )
    // O nonce volta só para o web que pediu (ele guarda e manda no `complete`); a URL vai direto à rede.
    return c.json({ authorizeUrl: oauthOf(a.oauth, platform)!.oauth.authorizeUrl(state), nonce }, 201)
  })

  /**
   * Volta da rede. Não conclui nada (o navegador que chega aqui pode ser de
   * outra pessoa): só confere a assinatura do state para saber a origem do web
   * e repassa `code`/`state` (ou o `error`) à página de retorno, que conclui
   * com o JWT da pessoa em `POST …/complete`.
   */
  app.get('/connections/:platform/callback', (c) => {
    const parsed = PlatformParam.safeParse(c.req.param('platform'))
    if (!parsed.success) return c.json({ error: 'not_found' }, 404)
    const platform = parsed.data
    const state = c.req.query('state') ?? ''
    const peek = a.oauth ? peekConnectionState(state, platform, now()) : null
    if (!peek || !a.webOrigins.includes(peek.r)) {
      return c.redirect(backTo(firstWeb, DEFAULT_RETURN_TO, platform, 'state_invalid'), 302)
    }
    const u = new URL(RETURN_PAGE, peek.r)
    u.searchParams.set('rede', platform)
    const code = c.req.query('code')
    const error = c.req.query('error')
    if (code && !error) u.searchParams.set('code', code)
    else u.searchParams.set('error', error ?? 'access_denied')
    u.searchParams.set('state', state)
    return c.redirect(u.href, 302)
  })

  /**
   * Conclui a conexão: exige o JWT de quem começou o fluxo (`sub === state.u`),
   * acesso à company do state e o nonce que só o web dessa pessoa recebeu.
   */
  app.post('/connections/:platform/complete', async (c) => {
    const parsed = PlatformParam.safeParse(c.req.param('platform'))
    if (!parsed.success) return c.json({ error: 'not_found' }, 404)
    const platform = parsed.data
    const body = await readBody(c, CompleteBody)
    if (!body) return c.json({ error: 'invalid_body' }, 400)
    const fail = (code: string) => c.json({ error: code }, COMPLETE_STATUS[code] ?? 500)
    if (!a.oauth || !oauthOf(a.oauth, platform)) return fail('not_configured')
    let state
    try {
      state = verifyConnectionState(body.state, platform, body.nonce, now())
    } catch (err) {
      if (err instanceof OAuthStateError) return fail('state_invalid')
      throw err
    }
    if (c.get('userId') !== state.u) return fail('forbidden')
    try {
      const ctx = await resolveRequestContext(a.sql, {
        userId: state.u,
        requestedCompanyId: state.c,
        action: `connect_${platform}`,
        origin: 'web',
        originDetail: `${platform}_oauth`,
      })
      const done = await completeConnection(a.oauth.connections, {
        platform,
        companyId: ctx.companyId,
        userId: ctx.userId,
        code: body.code,
        resolveAccount: (identity) => linkOwnAccountForConnection(a.actions, ctx, identity, { linkedinHandle: state.h ?? null }),
      })
      // LinkedIn sem conta: o worker acha o perfil pela foto do OAuth.
      if (!done.accountId) await a.actions.jobs.enqueueMatchLinkedIn({ companyId: ctx.companyId, connectionId: done.connectionId })
      return c.json({ platform, returnTo: state.t, username: done.username, displayName: done.displayName })
    } catch (err) {
      if (err instanceof ContextError) return fail('forbidden')
      if (err instanceof ActionError && err.code in COMPLETE_STATUS) {
        return c.json(err.detail ? { error: err.code, detail: err.detail } : { error: err.code }, COMPLETE_STATUS[err.code]!)
      }
      if (err instanceof ConnectionFlowError) return fail(err.code)
      console.error('complete da conexão:', redactSecrets(err instanceof Error ? `${err.name}: ${err.message}` : String(err)))
      return fail('internal')
    }
  })

  /** "É um destes?": liga o perfil escolhido (handle) ou colado (link) à conexão do LinkedIn sem conta. */
  app.post('/connections/linkedin/profile', async (c) => {
    const body = await readBody(c, ProfileBody)
    if (!body) return c.json({ error: 'invalid_body' }, 400)
    const r = await attachLinkedInProfile(a.actions, c.get('ctx'), {
      ...(body.handle ? { handle: body.handle } : {}),
      ...(body.profileUrl ? { profileUrl: body.profileUrl } : {}),
    })
    return c.json({ accountId: r.accountId }, 201)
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

  /**
   * Exclusão de dados da Meta: anonimiza as conexões daquele app-scoped id e
   * guarda o código; a URL devolvida é a de status, que a Meta e a pessoa consultam.
   */
  app.post('/connections/instagram/data-deletion', async (c) => {
    if (!a.oauth?.metaAppSecret) return c.json({ error: 'not_configured' }, 503)
    const userId = await signedUser(c)
    if (!userId) return c.json({ error: 'invalid_body' }, 400)
    const req = await recordDataDeletion(a.sql, { appScopedUserId: userId })
    const apiOrigin = new URL(a.oauth.redirectUris.instagram ?? c.req.url).origin
    return c.json({
      url: `${apiOrigin}/v1/connections/instagram/data-deletion/${req.confirmationCode}`,
      confirmation_code: req.confirmationCode,
    })
  })

  app.get('/connections/instagram/data-deletion/:code', async (c) => {
    const code = c.req.param('code')
    const req = /^[A-Za-z0-9-]{1,64}$/.test(code) ? await getDataDeletion(a.sql, code) : null
    if (!req) return c.json({ error: 'not_found' }, 404)
    return c.json({
      confirmation_code: req.confirmationCode,
      status: req.status,
      requested_at: req.requestedAt.toISOString(),
      completed_at: req.completedAt?.toISOString() ?? null,
    })
  })

  return app
}
