import { schema, withUser, type Sql } from '@repo/db'
import { asc, eq } from 'drizzle-orm'

export type ToolCallAudit = {
  userId: string
  /** Company onde a tool agiu; nulo se falhou antes de resolver (usa a primeira do usuário). */
  companyId: string | null
  clientId: string
  clientName: string | null
  tool: string
  durationMs: number
  errorCode: string | null
}

/**
 * Registra uma chamada de tool em `mcp_audit_log`, como o usuário (RLS). Nunca
 * grava argumentos. Falha de auditoria só vai para o log: não derruba nem muda
 * o resultado da tool. Sem company resolvida e sem nenhuma company do usuário,
 * não há onde gravar (company_id é obrigatório): só loga.
 */
export async function recordToolCall(sql: Sql, a: ToolCallAudit): Promise<void> {
  try {
    await withUser(sql, a.userId, async (tx) => {
      let companyId = a.companyId
      if (!companyId) {
        const [first] = await tx
          .select({ id: schema.companyUser.companyId })
          .from(schema.companyUser)
          .where(eq(schema.companyUser.profileId, a.userId))
          .orderBy(asc(schema.companyUser.createdAt), asc(schema.companyUser.companyId))
          .limit(1)
        companyId = first?.id ?? null
      }
      if (!companyId) {
        console.warn(`auditoria: ${a.tool} sem company para gravar (usuário ${a.userId}, ${a.errorCode ?? 'ok'})`)
        return
      }
      await tx.insert(schema.mcpAuditLog).values({
        companyId,
        profileId: a.userId,
        clientId: a.clientId,
        clientName: a.clientName,
        tool: a.tool,
        durationMs: Math.max(0, Math.round(a.durationMs)),
        errorCode: a.errorCode,
      })
    })
  } catch (err) {
    console.error(`auditoria: falha ao gravar ${a.tool}`, err)
  }
}
