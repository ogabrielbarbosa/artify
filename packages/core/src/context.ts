import { eq, sql as dsql } from 'drizzle-orm'
import { schema, withUser, type Origin, type Sql } from '@repo/db'

export type { Origin }

export type RequestContext = {
  userId: string
  companyId: string
  isPlatformAdmin: boolean
  actingAsAdmin: boolean
  origin: Origin
  originDetail: string | null
}

export type ContextErrorCode = 'no_company' | 'forbidden' | 'company_required'

export class ContextError extends Error {
  readonly code: ContextErrorCode
  constructor(code: ContextErrorCode) {
    super(code)
    this.name = 'ContextError'
    this.code = code
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Descobre em qual company a requisição age. Roda como o usuário (RLS), nunca
 * como service role. Superadmin só entra em company alheia com id explícito,
 * e a entrada fica em `admin_access_log` — salvo `logAccess: false` (o transporte
 * decide o que registrar; a api não registra leituras).
 */
export async function resolveRequestContext(
  sql: Sql,
  input: {
    userId: string
    requestedCompanyId?: string
    action: string
    origin: Origin
    originDetail?: string | null
    /** Grava em `admin_access_log` quando o superadmin age em company alheia (padrão `true`). */
    logAccess?: boolean
  },
): Promise<RequestContext> {
  const { userId, requestedCompanyId, action, origin, logAccess = true } = input
  const originDetail = input.originDetail ?? null

  // userId vem do JWT já validado; se não for uuid, nada do que segue faz sentido.
  if (!UUID.test(userId)) throw new ContextError('forbidden')
  if (requestedCompanyId !== undefined && !UUID.test(requestedCompanyId)) {
    throw new ContextError('forbidden')
  }

  return withUser(sql, userId, async (tx) => {
    const [me] = await tx
      .select({ isPlatformAdmin: schema.profile.isPlatformAdmin })
      .from(schema.profile)
      .where(eq(schema.profile.id, userId))
    const isPlatformAdmin = me?.isPlatformAdmin ?? false

    // O superadmin enxerga todas as linhas de company_user pela RLS: filtra por perfil.
    const memberships = await tx
      .select({ companyId: schema.companyUser.companyId })
      .from(schema.companyUser)
      .where(eq(schema.companyUser.profileId, userId))

    const make = (companyId: string, actingAsAdmin: boolean): RequestContext => ({
      userId,
      companyId,
      isPlatformAdmin,
      actingAsAdmin,
      origin,
      originDetail,
    })

    if (requestedCompanyId !== undefined) {
      const wanted = requestedCompanyId.toLowerCase()
      if (memberships.some((m) => m.companyId === wanted)) return make(wanted, false)
      if (!isPlatformAdmin) throw new ContextError('forbidden')

      const [exists] = await tx
        .select({ id: schema.company.id })
        .from(schema.company)
        .where(eq(schema.company.id, wanted))
      if (!exists) throw new ContextError('forbidden')

      if (logAccess) await tx.execute(dsql`select public.log_admin_access(${wanted}::uuid, ${action})`)
      return make(wanted, true)
    }

    if (memberships.length === 0) throw new ContextError('no_company')
    if (memberships.length > 1) throw new ContextError('company_required')
    return make(memberships[0]!.companyId, false)
  })
}
