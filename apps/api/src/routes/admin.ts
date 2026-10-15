import { Hono } from 'hono'
import type { AppEnv } from '../app.js'

/**
 * Entrada do superadmin numa company (`x-company-id`). Quem confere o acesso e
 * grava `admin_access_log` é o middleware de company; a rota só confirma.
 * Montado em `/v1`.
 */
export function adminRoutes() {
  return new Hono<AppEnv>().post('/admin/enter', (c) => {
    const ctx = c.get('ctx')
    return c.json({ companyId: ctx.companyId, actingAsAdmin: ctx.actingAsAdmin })
  })
}
