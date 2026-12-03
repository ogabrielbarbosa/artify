import { ActionError, type ActionErrorCode } from '@repo/core'
import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { z } from 'zod'

const STATUS: Record<ActionErrorCode, ContentfulStatusCode> = {
  invalid_handle: 400,
  invalid_url: 400,
  account_exists: 409,
  own_exists: 409,
  unsupported_platform: 400,
  invalid_format: 400,
  not_found: 404,
  invalid_body: 400,
  missing_argument: 400,
  invalid_args: 400,
  invalid_content: 400,
  invalid_post: 400,
  conflict: 409,
  not_configured: 503,
  company_required: 400,
  forbidden: 403,
  rate_limited: 429,
  quota_exceeded: 429,
  not_connected: 409,
  not_publishable: 400,
  account_mismatch: 409,
  own_account_required: 409,
  not_cancelable: 409,
  invalid_canvas: 400,
  not_canvas: 400,
  use_canvas: 400,
  already_exists: 409,
  canvas_not_exported: 409,
  stale_export: 409,
}

/** `ActionError` vira `{ error: code, detail? }` com o status do código (`detail` é o texto para a pessoa, quando há); o resto segue para o `onError`. */
export function actionErrorResponse(c: Context, err: unknown): Response | null {
  if (err instanceof ActionError) return c.json(err.detail ? { error: err.code, detail: err.detail } : { error: err.code }, STATUS[err.code])
  return null
}

/** Corpo JSON validado; `null` quando não é JSON ou não bate com o schema (a rota responde `invalid_body`). */
export async function readBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T> | null> {
  let raw: unknown
  try {
    raw = await c.req.json()
  } catch {
    return null
  }
  const parsed = schema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export const invalidBody = (c: Context) => c.json({ error: 'invalid_body' }, 400)
