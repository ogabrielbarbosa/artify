import { ContextError, resolveRequestContext, type ContextErrorCode } from '@repo/core'
import type { Sql } from '@repo/db'
import { createMiddleware } from 'hono/factory'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { AppEnv } from '../app.js'

/** Clientes próprios que se identificam pelo header `x-client` (vira `origin_detail`). */
const CLIENTS = new Set(['extension', 'desktop'])

const STATUS: Record<ContextErrorCode, ContentfulStatusCode> = {
  forbidden: 403,
  no_company: 409,
  company_required: 400,
}

/** Métodos que só leem: não entram no `admin_access_log` (as leituras pelo Supabase também não). */
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Monta o `RequestContext` a partir do usuário autenticado e do header `x-company-id`.
 * Superadmin em company alheia: registra `POST /v1/admin/enter` e toda ação que não é leitura.
 */
export function company(sql: Sql) {
  return createMiddleware<AppEnv>(async (c, next) => {
    try {
      const ctx = await resolveRequestContext(sql, {
        userId: c.get('userId'),
        requestedCompanyId: c.req.header('x-company-id'),
        action: `${c.req.method} ${c.req.path}`,
        origin: 'web',
        // A extensão do navegador fala o mesmo `/v1` do web; só o rastro muda.
        originDetail: CLIENTS.has(c.req.header('x-client') ?? '') ? c.req.header('x-client')! : null,
        logAccess: !READ_METHODS.has(c.req.method),
      })
      c.set('ctx', ctx)
    } catch (err) {
      if (err instanceof ContextError) return c.json({ error: err.code }, STATUS[err.code])
      throw err
    }
    await next()
  })
}
