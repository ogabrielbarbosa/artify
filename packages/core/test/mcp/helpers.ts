import { randomUUID } from 'node:crypto'
import { expect } from 'vitest'
import type { Sql } from '@repo/db'
import { adminSql, creatorFor } from '@repo/db/testing'
import type { ActionDeps, JobsPort } from '../../src/index.js'
import { runTool, TOOLS, type ToolContext, type ToolErrorMeta } from '../../src/mcp/index.js'

/**
 * Resultado de tool visto pelos testes: `structuredContent` no sucesso, `_meta`
 * no erro (um ou outro fica `undefined`; o teste sabe qual caso exercita).
 */
export type TestToolResult = {
  content: [{ type: 'text'; text: string }]
  isError?: boolean
  structuredContent: Record<string, unknown>
  _meta: ToolErrorMeta
  companyId: string | null
  errorCode: string | null
}

export type U = { userId: string; companyId: string }

const noJobs = new Proxy({} as JobsPort, {
  get: () => () => Promise.reject(new Error('tool de leitura não enfileira')),
})

export const makeCaller = (sql: Sql, jobs: JobsPort = noJobs, ai?: ActionDeps['ai'], extra: Partial<ActionDeps> = {}) => {
  const deps: ActionDeps = { sql, jobs, ...(ai ? { ai } : {}), ...extra }
  return async (name: string, args: Record<string, unknown>, u: U) => {
    const def = TOOLS.find((t) => t.name === name)
    if (!def) throw new Error(`tool ${name} não existe`)
    const tc: ToolContext = {
      deps,
      userId: u.userId,
      isPlatformAdmin: false,
      clientName: 'Claude',
      clientId: randomUUID(),
    }
    const res = await runTool(def, args, tc)
    if (!res.isError) expect(def.output.safeParse(res.structuredContent).success).toBe(true)
    return res as unknown as TestToolResult
  }
}

export async function account(companyId: string, kind: 'own' | 'rival' | 'reference', handle: string) {
  const [row] = await adminSql<{ id: string }[]>`
    insert into public.account (company_id, creator_id, kind, handle, origin)
    values (${companyId}, ${await creatorFor(companyId, kind)}, ${kind}, ${handle}, 'web') returning id`
  return row!.id
}
