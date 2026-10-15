import { and, eq, inArray } from 'drizzle-orm'
import { schema, withUser, type Sql } from '@repo/db'
import { ActionError } from '../actions/deps.js'
import { ContextError, resolveRequestContext, type RequestContext } from '../context.js'
import { normalizeHandle } from '../normalize.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Uma opção de company para o modelo escolher (`company_required`). */
export type CompanyOption = { id: string; name: string; own_handle: string | null }

/** Nome comparável: sem acento, sem espaços nas pontas, minúsculo. */
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase()

/**
 * Companies que o usuário pode escolher, com o @ da conta própria. Roda como o
 * usuário (RLS): membro vê as suas; superadmin, com `all`, vê todas.
 */
async function companyOptions(sql: Sql, userId: string, all: boolean): Promise<CompanyOption[]> {
  return withUser(sql, userId, async (tx) => {
    const memberIds = all
      ? null
      : (
          await tx
            .select({ id: schema.companyUser.companyId })
            .from(schema.companyUser)
            .where(eq(schema.companyUser.profileId, userId))
        ).map((m) => m.id)
    if (memberIds && memberIds.length === 0) return []

    const rows = await tx
      .select({ id: schema.company.id, name: schema.company.name, ownHandle: schema.account.handle })
      .from(schema.company)
      .leftJoin(schema.account, and(eq(schema.account.companyId, schema.company.id), eq(schema.account.kind, 'own')))
      .where(memberIds ? inArray(schema.company.id, memberIds) : undefined)
      .orderBy(schema.company.name)
    return rows.map((r) => ({ id: r.id, name: r.name, own_handle: r.ownHandle }))
  })
}

function companyRequired(options: CompanyOption[], detail: string): ActionError {
  return new ActionError('company_required', detail, { options })
}

/**
 * Resolve o `company?` de uma tool e monta o `RequestContext` (origem `mcp`).
 * `company` aceita id, nome (sem acento, qualquer caixa) ou @ da conta própria.
 * Sem `company`: a única company do usuário. Membro só alcança as suas; o
 * superadmin alcança qualquer uma, e o acesso a company alheia fica em
 * `admin_access_log` (pelo `resolveRequestContext`, com `action`).
 * Ambíguo, sem match ou ausente com várias → `company_required` com `options`.
 */
export async function resolveToolCompany(
  sql: Sql,
  a: { userId: string; isPlatformAdmin: boolean; company?: string; action: string; originDetail: string | null },
): Promise<RequestContext> {
  const base = { userId: a.userId, action: a.action, origin: 'mcp' as const, originDetail: a.originDetail }
  const wanted = a.company?.trim()

  const resolve = async (requestedCompanyId?: string) => {
    try {
      return await resolveRequestContext(sql, {
        ...base,
        ...(requestedCompanyId ? { requestedCompanyId } : {}),
      })
    } catch (err) {
      if (!(err instanceof ContextError)) throw err
      if (err.code === 'company_required') {
        throw companyRequired(await companyOptions(sql, a.userId, false), 'você participa de mais de uma company')
      }
      throw new ActionError('forbidden', err.code === 'no_company' ? 'usuário sem company' : undefined)
    }
  }

  if (!wanted) return resolve()
  if (UUID.test(wanted)) return resolve(wanted.toLowerCase())

  const candidates = await companyOptions(sql, a.userId, a.isPlatformAdmin)
  const name = fold(wanted)
  const handle = normalizeHandle(wanted)
  const matches = candidates.filter((c) => fold(c.name) === name || (handle !== null && c.own_handle === handle))

  if (matches.length === 1) return resolve(matches[0]!.id)
  if (matches.length > 1) throw companyRequired(matches, `mais de uma company bate com "${wanted}"`)
  throw companyRequired(await companyOptions(sql, a.userId, false), `nenhuma company bate com "${wanted}"`)
}
