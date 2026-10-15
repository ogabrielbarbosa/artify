import { and, desc, eq, inArray, sql as dsql } from 'drizzle-orm'
import { z } from 'zod'
import { schema, withUser } from '@repo/db'
import { ActionError, type ActionDeps } from '../../actions/deps.js'
import type { RequestContext } from '../../context.js'
import { clientLabel, type ToolContext, type ToolDef } from '../define.js'
import { resolveToolCompany, type CompanyOption } from '../company.js'
import { WORKSPACE_URI } from '../resources.js'
import { fmtNumber, toSaoPauloIso } from '../format.js'

const accountStatus = z.enum(['active', 'not_found', 'paused'])
const accountRef = z.object({ id: z.string(), handle: z.string(), status: accountStatus })

export const WorkspaceOutput = z.object({
  company: z.object({ id: z.string(), name: z.string(), niche: z.string().nullable() }),
  own_account: z
    .object({
      id: z.string(),
      handle: z.string(),
      followers: z.number().int().nullable(),
      followers_null_reason: z.literal('not_provided').nullable(),
      status: accountStatus,
      last_synced_at: z.string().nullable(),
    })
    .nullable(),
  rivals: z.array(accountRef),
  references: z.array(accountRef),
  subreddits: z.array(z.object({ id: z.string(), name: z.string(), is_active: z.boolean() })),
  jobs_in_progress: z.array(
    z.object({
      id: z.string(),
      kind: z.string(),
      status: z.enum(['queued', 'running']),
      progress: z.number().int(),
      total: z.number().int().nullable(),
      account_handle: z.string().nullable(),
      created_at: z.string(),
    }),
  ),
  pipeline: z.object({
    idea: z.number().int(),
    script: z.number().int(),
    ready: z.number().int(),
    published: z.number().int(),
  }),
})
export type Workspace = z.infer<typeof WorkspaceOutput>

/** Contexto da company do `ctx`: o que o modelo precisa saber no começo da conversa. */
export async function getWorkspace(deps: ActionDeps, ctx: RequestContext): Promise<Workspace> {
  return withUser(deps.sql, ctx.userId, async (tx) => {
    const cid = ctx.companyId
    const [company] = await tx
      .select({ id: schema.company.id, name: schema.company.name, niche: schema.company.niche })
      .from(schema.company)
      .where(eq(schema.company.id, cid))
    if (!company) throw new Error(`company ${cid} invisível para o usuário do contexto`)

    const accounts = await tx
      .select({
        id: schema.account.id,
        kind: schema.account.kind,
        handle: schema.account.handle,
        status: schema.account.status,
        lastSyncedAt: schema.account.lastSyncedAt,
      })
      .from(schema.account)
      .where(eq(schema.account.companyId, cid))
      .orderBy(schema.account.handle)

    const own = accounts.find((a) => a.kind === 'own')
    let followers: number | null = null
    if (own) {
      const [snap] = await tx
        .select({ followers: schema.accountSnapshot.followers })
        .from(schema.accountSnapshot)
        .where(and(eq(schema.accountSnapshot.companyId, cid), eq(schema.accountSnapshot.accountId, own.id)))
        .orderBy(desc(schema.accountSnapshot.capturedAt))
        .limit(1)
      followers = snap?.followers ?? null
    }

    const subreddits = await tx
      .select({ id: schema.subreddit.id, name: schema.subreddit.name, isActive: schema.subreddit.isActive })
      .from(schema.subreddit)
      .where(eq(schema.subreddit.companyId, cid))
      .orderBy(schema.subreddit.name)

    const jobs = await tx
      .select({
        id: schema.job.id,
        kind: schema.job.kind,
        status: schema.job.status,
        progress: schema.job.progress,
        total: schema.job.total,
        accountHandle: schema.account.handle,
        createdAt: schema.job.createdAt,
      })
      .from(schema.job)
      .leftJoin(schema.account, eq(schema.account.id, schema.job.accountId))
      .where(and(eq(schema.job.companyId, cid), inArray(schema.job.status, ['queued', 'running'])))
      .orderBy(desc(schema.job.createdAt))

    const counts = await tx
      .select({ status: schema.pipelineCard.status, n: dsql<number>`count(*)::int` })
      .from(schema.pipelineCard)
      .where(eq(schema.pipelineCard.companyId, cid))
      .groupBy(schema.pipelineCard.status)
    const pipeline = { idea: 0, script: 0, ready: 0, published: 0 }
    for (const c of counts) pipeline[c.status] = c.n

    const ref = (kind: 'rival' | 'reference') =>
      accounts.filter((a) => a.kind === kind).map((a) => ({ id: a.id, handle: a.handle, status: a.status }))

    return {
      company,
      own_account: own
        ? {
            id: own.id,
            handle: own.handle,
            followers,
            followers_null_reason: followers === null ? ('not_provided' as const) : null,
            status: own.status,
            last_synced_at: toSaoPauloIso(own.lastSyncedAt),
          }
        : null,
      rivals: ref('rival'),
      references: ref('reference'),
      subreddits: subreddits.map((s) => ({ id: s.id, name: s.name, is_active: s.isActive })),
      jobs_in_progress: jobs.map((j) => ({
        id: j.id,
        kind: j.kind,
        status: j.status as 'queued' | 'running',
        progress: j.progress,
        total: j.total,
        account_handle: j.accountHandle,
        created_at: toSaoPauloIso(j.createdAt)!,
      })),
      pipeline,
    }
  })
}

const STATUS_PT = { active: 'ativa', not_found: 'não encontrada', paused: 'pausada' } as const

/** Resumo em texto do workspace: é o que o modelo lê primeiro. */
export function summarizeWorkspace(w: Workspace): string {
  const lines = [`Company: ${w.company.name}${w.company.niche ? ` (nicho: ${w.company.niche})` : ' (nicho não informado)'}.`]
  lines.push(
    w.own_account
      ? `Conta própria: @${w.own_account.handle}, ${fmtNumber(w.own_account.followers)} seguidores (${STATUS_PT[w.own_account.status]}).`
      : 'Conta própria: nenhuma cadastrada (use `add_account` com kind `own`).',
  )
  const handles = (list: Workspace['rivals']) => list.map((a) => `@${a.handle}`).join(', ')
  lines.push(`Rivais (${w.rivals.length}): ${w.rivals.length ? handles(w.rivals) : 'nenhum'}.`)
  lines.push(`Referências (${w.references.length}): ${w.references.length ? handles(w.references) : 'nenhuma'}.`)
  lines.push(
    `Subreddits (${w.subreddits.length}): ${w.subreddits.length ? w.subreddits.map((s) => `r/${s.name}`).join(', ') : 'nenhum'}.`,
  )
  lines.push(`Jobs em andamento: ${w.jobs_in_progress.length}.`)
  const p = w.pipeline
  lines.push(`Pipeline: ${p.idea} ideias, ${p.script} roteiros, ${p.ready} prontos, ${p.published} publicados.`)
  return lines.join('\n')
}

export const getWorkspaceTool: ToolDef<z.ZodObject<{}>, typeof WorkspaceOutput> = {
  name: 'get_workspace',
  title: 'Contexto do workspace',
  description:
    'Chame no início da conversa: devolve a company (nome e nicho), a conta própria (@, seguidores, status), ' +
    'rivais e referências, subreddits, jobs em andamento e a contagem da pipeline por status. ' +
    'Use também para conferir o estado antes de criar algo.',
  input: z.object({}),
  output: WorkspaceOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, _args, tc) {
    const data = await getWorkspace(tc.deps, ctx)
    return { summary: summarizeWorkspace(data), data }
  },
}

/**
 * Recurso `autor://workspace`: o mesmo JSON de `get_workspace` para a company
 * única do usuário. Com várias, um texto pedindo a tool com `company` (recurso
 * não tem argumento), com as opções.
 */
export async function readWorkspaceResource(tc: ToolContext): Promise<{ uri: string; mimeType: string; text: string }> {
  try {
    const ctx = await resolveToolCompany(tc.deps.sql, {
      userId: tc.userId,
      isPlatformAdmin: tc.isPlatformAdmin,
      action: 'mcp resource workspace',
      originDetail: clientLabel(tc.clientName, tc.clientId),
    })
    const data = await getWorkspace(tc.deps, ctx)
    return { uri: WORKSPACE_URI, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }
  } catch (err) {
    if (!(err instanceof ActionError) || err.code !== 'company_required') throw err
    const options = ((err.data?.options ?? []) as CompanyOption[])
      .map((o) => `- ${o.name}${o.own_handle ? ` (@${o.own_handle})` : ''}: ${o.id}`)
      .join('\n')
    const text =
      'Você tem acesso a mais de uma company, e o recurso não sabe qual mostrar. ' +
      'Chame a tool `get_workspace` passando `company` (id, nome ou @ da conta própria).' +
      (options ? `\nOpções:\n${options}` : '')
    return { uri: WORKSPACE_URI, mimeType: 'text/plain', text }
  }
}

// ---------------------------------------------------------------------------
// list_companies (superadmin)
// ---------------------------------------------------------------------------

const ListCompaniesInput = z.object({
  query: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('Filtra por parte do nome da company, do @ da conta própria ou do e-mail do dono.'),
})

const ListCompaniesOutput = z.object({
  companies: z.array(
    z.object({ id: z.string(), name: z.string(), own_handle: z.string().nullable(), owner_email: z.string().nullable() }),
  ),
})

/** Sem acento, minúsculo: a busca do `query` não depende de caixa nem de acento. */
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

export const listCompaniesTool: ToolDef<typeof ListCompaniesInput, typeof ListCompaniesOutput> = {
  name: 'list_companies',
  title: 'Listar companies (superadmin)',
  description:
    'Só para superadmin. Use para achar a company de um cliente antes de agir nela: devolve id, nome, @ da conta ' +
    'própria e e-mail do dono. Depois passe `company` (id, nome ou @) nas outras tools.',
  input: ListCompaniesInput,
  output: ListCompaniesOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  adminOnly: true,
  async handler(ctx, args, tc) {
    if (!tc.isPlatformAdmin) throw new ActionError('forbidden', 'list_companies é só para superadmin')
    const rows = await withUser(tc.deps.sql, ctx.userId, (tx) =>
      tx.execute<{ company_id: string; name: string; own_handle: string | null; owner_email: string | null }>(
        dsql`select company_id, name, own_handle, owner_email from public.admin_companies()`,
      ),
    )
    const q = args.query ? fold(args.query.replace(/^@/, '')) : null
    const companies = [...rows]
      .map((r) => ({ id: r.company_id, name: r.name, own_handle: r.own_handle, owner_email: r.owner_email }))
      .filter((c) => !q || [c.name, c.own_handle, c.owner_email].some((v) => v !== null && fold(v).includes(q)))
    const lines = [
      `${companies.length} companies${args.query ? ` para "${args.query}"` : ''}.`,
      ...companies.map(
        (c) => `- ${c.name}${c.own_handle ? ` (@${c.own_handle})` : ''}${c.owner_email ? `, dono ${c.owner_email}` : ''}: ${c.id}`,
      ),
    ]
    return { summary: lines.join('\n'), data: { companies } }
  },
}
