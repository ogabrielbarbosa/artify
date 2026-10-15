import { ContextError, resolveRequestContext, type ContextErrorCode } from '@repo/core'
import type { Sql } from '@repo/db'
import { createMiddleware } from 'hono/factory'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { AppEnv } from '../app.js'

const STATUS: Record<ContextErrorCode, ContentfulStatusCode> = {
  forbidden: 403,
  no_company: 409,
  company_required: 400,
}

/** Monta o `RequestContext` a partir do usuário autenticado e do header `x-company-id`. */
export function company(sql: Sql) {
  return createMiddleware<AppEnv>(async (c, next) => {
    try {
      const ctx = await resolveRequestContext(sql, {
        userId: c.get('userId'),
        requestedCompanyId: c.req.header('x-company-id'),
        action: `${c.req.method} ${c.req.path}`,
        origin: 'web',
      })
      c.set('ctx', ctx)
    } catch (err) {
      if (err instanceof ContextError) return c.json({ error: err.code }, STATUS[err.code])
      throw err
    }
    await next()
  })
}
