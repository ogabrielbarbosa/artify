import type { SupabaseClient } from '@supabase/supabase-js'
import { createMiddleware } from 'hono/factory'
import type { AppEnv } from '../app.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Valida o JWT do Supabase (`Authorization: Bearer`) e grava `userId`. Qualquer falha é 401.
 * Token emitido para um cliente OAuth (claim `client_id`, o do MCP) também é 401: o `/v1` é só do web.
 */
export function auth(supabase: SupabaseClient) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const match = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '')
    const token = match?.[1]
    if (!token) return c.json({ error: 'unauthorized' }, 401)

    let sub: unknown
    try {
      const { data, error } = await supabase.auth.getClaims(token)
      if (error || !data) return c.json({ error: 'unauthorized' }, 401)
      if (data.claims.client_id != null) return c.json({ error: 'unauthorized' }, 401)
      sub = data.claims.sub
    } catch {
      return c.json({ error: 'unauthorized' }, 401)
    }
    if (typeof sub !== 'string' || !UUID.test(sub)) return c.json({ error: 'unauthorized' }, 401)

    c.set('userId', sub.toLowerCase())
    await next()
  })
}
