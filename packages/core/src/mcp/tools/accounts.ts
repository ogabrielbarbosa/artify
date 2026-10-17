import { sql as dsql } from 'drizzle-orm'
import { z } from 'zod'
import { withUser } from '@repo/db'
import type { ToolDef } from '../define.js'
import { addAccount, removeAccount, syncAccountNow, syncProfileNow, type AccountRow } from '../../actions/accounts.js'
import {
  CONFIRM_FIRST,
  fmtNumber,
  jobQueuedLine,
  metricFields,
  metricWithReason,
  toNumber,
  toSaoPauloIso,
} from '../format.js'
import { resolveAccountRef } from '../refs.js'
import { AccountKind, postLine, PostSummary, selectPostSummaries } from './posts.js'

const AccountStatus = z.enum(['active', 'not_found', 'paused'])
const Origin = z.enum(['web', 'mcp', 'automation', 'api'])
const KIND_PT = { own: 'própria', rival: 'rival', reference: 'referência' } as const

// ---------------------------------------------------------------------------
// list_accounts
// ---------------------------------------------------------------------------

const ListAccountsInput = z.object({
  kind: AccountKind.optional().describe('Só contas deste tipo: `own` (própria), `rival` ou `reference`.'),
})

const ProfileFields = {
  display_name: z.string().nullable(),
  bio: z.string().nullable(),
  external_url: z.string().nullable(),
  is_verified: z.boolean(),
  category: z.string().nullable(),
}

const AccountItem = z.object({
  id: z.string(),
  handle: z.string(),
  kind: AccountKind,
  status: AccountStatus,
  ...ProfileFields,
  ...metricFields(['followers'] as const),
  posts_collected: z.number().int(),
  last_synced_at: z.string().nullable(),
  origin: Origin,
  origin_detail: z.string().nullable(),
})
const ListAccountsOutput = z.object({ accounts: z.array(AccountItem) })

export const listAccountsTool: ToolDef<typeof ListAccountsInput, typeof ListAccountsOutput> = {
  name: 'list_accounts',
  title: 'Listar contas',
  description:
    'Use para ver as contas acompanhadas (a própria, rivais e referências) com status, seguidores, quantos posts ' +
    'foram coletados, última sincronização e por onde foram adicionadas. Bom antes de comparar rivais ou ' +
    'escolher uma conta para `get_account_overview`.',
  input: ListAccountsInput,
  output: ListAccountsOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const rows = await withUser(tc.deps.sql, ctx.userId, (tx) =>
      tx.execute<{
        id: string
        handle: string
        kind: z.infer<typeof AccountKind>
        status: z.infer<typeof AccountStatus>
        followers: number | null
        posts_collected: number
        last_synced_at: string | null
        origin: z.infer<typeof Origin>
        origin_detail: string | null
        display_name: string | null
        bio: string | null
        external_url: string | null
        is_verified: boolean
        category: string | null
      }>(dsql`
        select a.id, a.handle, a.kind, a.status, a.last_synced_at, a.origin, a.origin_detail,
          a.display_name, a.bio, a.external_url, a.is_verified, a.category,
          (select s.followers from public.account_snapshot s
           where s.account_id = a.id and s.company_id = a.company_id and s.followers is not null
           order by s.captured_at desc limit 1) as followers,
          (select count(*)::int from public.post p where p.account_id = a.id and p.company_id = a.company_id) as posts_collected
        from public.account a
        where a.company_id = ${ctx.companyId}::uuid
          ${args.kind ? dsql`and a.kind = ${args.kind}::public.account_kind` : dsql``}
        order by case a.kind when 'own' then 0 when 'rival' then 1 else 2 end, a.handle
      `),
    )
    const accounts = [...rows].map((r) => ({
      id: r.id,
      handle: r.handle,
      kind: r.kind,
      status: r.status,
      display_name: r.display_name,
      bio: r.bio,
      external_url: r.external_url,
      is_verified: r.is_verified,
      category: r.category,
      ...metricWithReason('followers', r.followers),
      posts_collected: r.posts_collected,
      last_synced_at: toSaoPauloIso(r.last_synced_at),
      origin: r.origin,
      origin_detail: r.origin_detail,
    }))
    const lines = [
      `${accounts.length} contas.`,
      ...accounts.map(
        (a) =>
          `- @${a.handle} (${KIND_PT[a.kind]}, ${a.status}${a.is_verified ? ', verificado' : ''}): ` +
          `${a.followers === null ? 'seguidores desconhecidos' : `${fmtNumber(a.followers)} seguidores`}, ` +
          `${a.posts_collected} posts coletados (id ${a.id})`,
      ),
    ]
    return { summary: lines.join('\n'), data: { accounts } }
  },
}

// ---------------------------------------------------------------------------
// get_account_overview
// ---------------------------------------------------------------------------

const OverviewInput = z.object({
  account: z.string().min(1).describe('Conta: id ou @ (com ou sem `@`).'),
  period_days: z.number().int().min(1).max(365).optional().describe('Janela em dias até agora (padrão 30).'),
})

const OverviewOutput = z.object({
  account: z.object({ id: z.string(), handle: z.string(), kind: AccountKind, status: AccountStatus, ...ProfileFields }),
  period_days: z.number().int(),
  period_start: z.string(),
  period_end: z.string(),
  ...metricFields(['followers_start', 'followers_end', 'followers_change', 'median_views', 'views', 'likes', 'comments'] as const),
  posts: z.number().int().describe('Posts publicados no período.'),
  top_posts: z.array(PostSummary).describe('Os 3 posts do período com mais views.'),
})

export const getAccountOverviewTool: ToolDef<typeof OverviewInput, typeof OverviewOutput> = {
  name: 'get_account_overview',
  title: 'Resumo de uma conta',
  description:
    'Use para avaliar como uma conta (a sua ou de um rival) foi no período: seguidores no início e no fim e a ' +
    'variação, posts publicados, mediana de views, somas de views, curtidas e comentários e os 3 posts com mais views.',
  input: OverviewInput,
  output: OverviewOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const days = args.period_days ?? 30
    return withUser(tc.deps.sql, ctx.userId, async (tx) => {
      const acc = await resolveAccountRef(tx, ctx, args.account)
      const [range] = await tx.execute<{ from: string; to: string }>(dsql`
        select (now() - make_interval(days => ${days}))::text as from, now()::text as to
      `)
      const { from, to } = range!
      const [s] = await tx.execute<{
        followers_now: number | null
        followers_start: number | null
        views: string | null
        likes: string | null
        comments: string | null
        posts: number
      }>(dsql`
        select followers_now, followers_start, views, likes, comments, posts
        from public.dashboard_summary(${acc.id}::uuid, ${from}::timestamptz, ${to}::timestamptz)
      `)
      const [m] = await tx.execute<{ median_views: string | null }>(dsql`
        select (percentile_cont(0.5) within group (order by p.views))::numeric as median_views
        from public.post p
        where p.account_id = ${acc.id}::uuid and p.company_id = ${ctx.companyId}::uuid
          and p.posted_at >= ${from}::timestamptz and p.posted_at < ${to}::timestamptz
      `)
      const top = await selectPostSummaries(tx, {
        companyId: ctx.companyId,
        where: [
          dsql`p.account_id = ${acc.id}::uuid`,
          dsql`p.posted_at >= ${from}::timestamptz and p.posted_at < ${to}::timestamptz`,
        ],
        sort: 'views',
        limit: 3,
      })

      const start = s?.followers_start ?? null
      const end = s?.followers_now ?? null
      const change = start !== null && end !== null ? end - start : null
      const data = {
        account: {
          id: acc.id,
          handle: acc.handle,
          kind: acc.kind,
          status: acc.status,
          display_name: acc.displayName,
          bio: acc.bio,
          external_url: acc.externalUrl,
          is_verified: acc.isVerified,
          category: acc.category,
        },
        period_days: days,
        period_start: toSaoPauloIso(from)!,
        period_end: toSaoPauloIso(to)!,
        ...metricWithReason('followers_start', start),
        ...metricWithReason('followers_end', end),
        ...metricWithReason('followers_change', change),
        ...metricWithReason('median_views', toNumber(m?.median_views)),
        ...metricWithReason('views', toNumber(s?.views)),
        // Sem posts no período não há curtida a esconder: a soma só não existe.
        ...metricWithReason('likes', toNumber(s?.likes), (s?.posts ?? 0) === 0 ? 'not_provided' : 'hidden_by_account'),
        ...metricWithReason('comments', toNumber(s?.comments)),
        posts: s?.posts ?? 0,
        top_posts: top.map(({ cursorKey: _c, ...p }) => p),
      }

      const signed = (n: number | null) => (n === null ? 'desconhecida' : `${n > 0 ? '+' : ''}${fmtNumber(n)}`)
      const lines = [
        `@${acc.handle} nos últimos ${days} dias: seguidores ${fmtNumber(start)} → ${fmtNumber(end)} (variação ${signed(change)}).`,
        `${data.posts} posts; mediana de ${fmtNumber(data.median_views)} views; somas: ${fmtNumber(data.views)} views, ` +
          `${fmtNumber(data.likes)} curtidas, ${fmtNumber(data.comments)} comentários.`,
        data.top_posts.length ? 'Top 3 por views:' : 'Nenhum post no período.',
        ...data.top_posts.map(postLine),
      ]
      return { summary: lines.join('\n'), data }
    })
  },
}

// ---------------------------------------------------------------------------
// Ações: add_account, remove_account, sync_account
// ---------------------------------------------------------------------------

const AccountRef = z.object({
  id: z.string(),
  handle: z.string(),
  kind: AccountKind,
  status: AccountStatus,
  origin: Origin,
  origin_detail: z.string().nullable(),
})
const toAccountRef = (r: AccountRow): z.infer<typeof AccountRef> => ({
  id: r.id,
  handle: r.handle,
  kind: r.kind,
  status: r.status,
  origin: r.origin,
  origin_detail: r.originDetail,
})
const accountArg = z.string().min(1).describe('Conta: id ou @ (com ou sem `@`).')

const AddAccountInput = z.object({
  handle: z.string().min(1).describe('@ do Instagram (com ou sem `@`) ou link do perfil.'),
  kind: z.enum(['own', 'rival']).describe('`own` para a conta do próprio criador (só uma por company), `rival` para concorrente.'),
})
const AddAccountOutput = z.object({ account: AccountRef, job_id: z.string() })

export const addAccountTool: ToolDef<typeof AddAccountInput, typeof AddAccountOutput> = {
  name: 'add_account',
  title: 'Adicionar conta',
  description:
    'Use quando o usuário pedir para acompanhar uma conta do Instagram: a própria (`own`) ou de um rival (`rival`). ' +
    'Cadastra e dispara a coleta completa dos posts (demora alguns minutos). Conta já cadastrada → ' +
    '`account_exists`; para atualizar, use `sync_account` (posts) ou `sync_profile` (foto, nome, bio e seguidores).',
  input: AddAccountInput,
  output: AddAccountOutput,
  annotations: {},
  collects: true,
  async handler(ctx, args, tc) {
    const { account, jobId } = await addAccount(tc.deps, ctx, { input: args.handle, kind: args.kind })
    return {
      summary: `Conta @${account.handle} (${KIND_PT[account.kind]}) cadastrada e coleta iniciada (id ${account.id}). ${jobQueuedLine(jobId)}`,
      data: { account: toAccountRef(account), job_id: jobId },
    }
  },
}

const RemoveAccountInput = z.object({ account: accountArg })
const RemoveAccountOutput = z.object({
  account_id: z.string(),
  handle: z.string(),
  deleted_posts: z.number().int().describe('Posts da conta apagados junto (com métricas e análises).'),
})

export const removeAccountTool: ToolDef<typeof RemoveAccountInput, typeof RemoveAccountOutput> = {
  name: 'remove_account',
  title: 'Remover conta',
  description:
    'Use quando o usuário quiser parar de acompanhar uma conta. Apaga a conta e todos os posts, métricas e ' +
    `análises dela; devolve quantos posts saíram. ${CONFIRM_FIRST}`,
  input: RemoveAccountInput,
  output: RemoveAccountOutput,
  annotations: { destructiveHint: true },
  async handler(ctx, args, tc) {
    const acc = await withUser(tc.deps.sql, ctx.userId, (tx) => resolveAccountRef(tx, ctx, args.account))
    const { deletedPosts } = await removeAccount(tc.deps, ctx, acc.id)
    return {
      summary: `Conta @${acc.handle} removida, com ${deletedPosts} posts apagados.`,
      data: { account_id: acc.id, handle: acc.handle, deleted_posts: deletedPosts },
    }
  },
}

const SyncAccountInput = z.object({ account: accountArg })
const SyncAccountOutput = z.object({ account_id: z.string(), handle: z.string(), job_id: z.string() })

export const syncAccountTool: ToolDef<typeof SyncAccountInput, typeof SyncAccountOutput> = {
  name: 'sync_account',
  title: 'Sincronizar conta',
  description:
    'Use para atualizar agora os posts recentes e as métricas deles numa conta já cadastrada (sem esperar a coleta ' +
    'diária). Conta que nunca foi coletada recebe a coleta completa. Não atualiza foto, nome, bio nem ' +
    'seguidores: para isso use `sync_profile`.',
  input: SyncAccountInput,
  output: SyncAccountOutput,
  annotations: {},
  collects: true,
  async handler(ctx, args, tc) {
    const acc = await withUser(tc.deps.sql, ctx.userId, (tx) => resolveAccountRef(tx, ctx, args.account))
    const { jobId } = await syncAccountNow(tc.deps, ctx, acc.id)
    return {
      summary: `Sincronização de @${acc.handle} iniciada. ${jobQueuedLine(jobId)}`,
      data: { account_id: acc.id, handle: acc.handle, job_id: jobId },
    }
  },
}

const SyncProfileInput = z.object({ account: accountArg })
const SyncProfileOutput = z.object({ account_id: z.string(), handle: z.string(), job_id: z.string() })

export const syncProfileTool: ToolDef<typeof SyncProfileInput, typeof SyncProfileOutput> = {
  name: 'sync_profile',
  title: 'Sincronizar perfil',
  description:
    'Use para atualizar agora a foto, o nome, a bio, o link e os seguidores de uma conta já cadastrada, sem ' +
    'coletar posts.',
  input: SyncProfileInput,
  output: SyncProfileOutput,
  annotations: {},
  collects: true,
  async handler(ctx, args, tc) {
    const acc = await withUser(tc.deps.sql, ctx.userId, (tx) => resolveAccountRef(tx, ctx, args.account))
    const { jobId } = await syncProfileNow(tc.deps, ctx, acc.id)
    return {
      summary: `Atualização do perfil de @${acc.handle} iniciada. ${jobQueuedLine(jobId)}`,
      data: { account_id: acc.id, handle: acc.handle, job_id: jobId },
    }
  },
}
