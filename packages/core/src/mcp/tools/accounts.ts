import { sql as dsql } from 'drizzle-orm'
import { OfficialAccount, officialAccountLine, readAccountOfficial } from '../../official.js'
import { z } from 'zod'
import { withUser } from '@repo/db'
import type { ToolDef } from '../define.js'
import { addAccount, ingestAccountNow, removeAccount, syncAccountNow, syncProfileNow, type AccountRow } from '../../actions/accounts.js'
import {
  CONFIRM_FIRST,
  fmtNumber,
  jobQueuedLine,
  metricFields,
  metricWithReason,
  platformArg,
  viewsReason,
  toNumber,
  toSaoPauloIso,
} from '../format.js'
import { resolveAccountRef, resolveCreatorRef } from '../refs.js'
import { AccountKind, postLine, PostSummary, selectPostSummaries } from './posts.js'

export { platformArg }

const AccountStatus = z.enum(['active', 'not_found', 'paused'])
const Origin = z.enum(['web', 'mcp', 'automation', 'api'])
const NETWORK_PT = { instagram: 'Instagram', linkedin: 'LinkedIn' } as const
const KIND_PT = { own: 'própria', rival: 'perfil de inspiração', reference: 'perfil de inspiração (só posts analisados)' } as const

// ---------------------------------------------------------------------------
// list_accounts
// ---------------------------------------------------------------------------

const ListAccountsInput = z.object({
  platform: platformArg.optional().describe('Só contas desta rede: `instagram` ou `linkedin`. Omita para ver as duas.'),
  kind: AccountKind.optional().describe('Só contas deste tipo: `own` (própria), `rival` (perfil de inspiração acompanhado) ou `reference` (perfil de inspiração só com posts analisados pelo link).'),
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
  platform: platformArg,
  handle: z.string(),
  kind: AccountKind,
  status: AccountStatus,
  ...ProfileFields,
  ...metricFields(['followers'] as const),
  posts_collected: z.number().int(),
  last_synced_at: z.string().nullable(),
  origin: Origin,
  origin_detail: z.string().nullable(),
  outliers_3x: z
    .number()
    .int()
    .describe('Posts com score ≥3x entre os 30 mais recentes com score (o perfil posta outliers com frequência?).'),
  scored_posts: z.number().int().describe('Quantos dos 30 posts mais recentes têm score (0 = ainda não dá para medir).'),
})
const ListAccountsOutput = z.object({ accounts: z.array(AccountItem) })

export const listAccountsTool: ToolDef<typeof ListAccountsInput, typeof ListAccountsOutput> = {
  name: 'list_accounts',
  title: 'Listar contas',
  description:
    'Use para ver as contas acompanhadas no Instagram e no LinkedIn (a própria e os perfis de inspiração, acompanhados ou só com posts analisados) com rede, ' +
    'status, seguidores, quantos posts foram coletados, última sincronização e por onde foram adicionadas. Passe ' +
    '`platform` para ver uma rede só. Traz também `outliers_3x` de `scored_posts` (posts ≥3x entre os recentes). ' +
    'Bom antes de comparar perfis de inspiração ou ' +
    'escolher uma conta para `get_account_overview`.',
  input: ListAccountsInput,
  output: ListAccountsOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const rows = await withUser(tc.deps.sql, ctx.userId, (tx) =>
      tx.execute<{
        id: string
        platform: z.infer<typeof platformArg>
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
        outliers_3x: number
        scored_posts: number
      }>(dsql`
        select a.id, a.platform, a.handle, a.kind, a.status, a.last_synced_at, a.origin, a.origin_detail,
          a.display_name, a.bio, a.external_url, a.is_verified, a.category,
          (select s.followers from public.account_snapshot s
           where s.account_id = a.id and s.company_id = a.company_id and s.followers is not null
           order by s.captured_at desc limit 1) as followers,
          (select count(*)::int from public.post p where p.account_id = a.id and p.company_id = a.company_id) as posts_collected,
          sc.outliers_3x, sc.scored_posts
        from public.account a
        cross join lateral (
          select count(*) filter (where r.outlier_score >= 3)::int as outliers_3x, count(*)::int as scored_posts
          from (
            select s.outlier_score from public.post_with_score s
            where s.account_id = a.id and s.company_id = a.company_id and s.outlier_score is not null
            order by s.posted_at desc nulls last limit 30
          ) r
        ) sc
        where a.company_id = ${ctx.companyId}::uuid
          ${args.kind ? dsql`and a.kind = ${args.kind}::public.account_kind` : dsql``}
          ${args.platform ? dsql`and a.platform = ${args.platform}::public.platform` : dsql``}
        order by case a.kind when 'own' then 0 when 'rival' then 1 else 2 end, a.platform, a.handle
      `),
    )
    const accounts = [...rows].map((r) => ({
      id: r.id,
      platform: r.platform,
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
      outliers_3x: r.outliers_3x,
      scored_posts: r.scored_posts,
    }))
    const lines = [
      `${accounts.length} contas.`,
      ...accounts.map(
        (a) =>
          `- @${a.handle} (${NETWORK_PT[a.platform]}, ${KIND_PT[a.kind]}, ${a.status}${a.is_verified ? ', verificado' : ''}): ` +
          `${a.followers === null ? 'seguidores desconhecidos' : `${fmtNumber(a.followers)} seguidores`}, ` +
          `${a.posts_collected} posts coletados` +
          `${a.scored_posts ? ` · ${a.outliers_3x} de ${a.scored_posts} posts ≥3x` : ''} (id ${a.id})`,
      ),
    ]
    return { summary: lines.join('\n'), data: { accounts } }
  },
}

// ---------------------------------------------------------------------------
// get_account_overview
// ---------------------------------------------------------------------------

type FollowersDay = { day: string; followers: number; net: number | null; days_since_previous: number | null }

/** "Seguidores por dia: melhor dia +150 (12/10), pior dia −12 (08/10)." (vazio sem nenhum líquido). */
function followersByDayLine(days: FollowersDay[]): string[] {
  const withNet = days.filter((d): d is FollowersDay & { net: number } => d.net !== null)
  if (withNet.length === 0) return []
  const best = withNet.reduce((x, y) => (y.net > x.net ? y : x))
  const worst = withNet.reduce((x, y) => (y.net < x.net ? y : x))
  const fmt = (d: FollowersDay & { net: number }) => {
    const n = `${d.net < 0 ? '−' : '+'}${fmtNumber(Math.abs(d.net))}`
    const span = d.days_since_previous !== null && d.days_since_previous > 1 ? ` em ${d.days_since_previous} dias` : ''
    return `${n}${span} (${d.day.slice(8, 10)}/${d.day.slice(5, 7)})`
  }
  return [`Seguidores por dia: melhor dia ${fmt(best)}, pior dia ${fmt(worst)}.`]
}

const OverviewInput = z.object({
  account: z.string().min(1).describe('Conta: id, @ do Instagram ou link `/in/` do LinkedIn.'),
  platform: platformArg
    .optional()
    .describe('Rede da conta; passe para um nome solto do LinkedIn (sem o link), que o @ do Instagram não cobre.'),
  period_days: z.number().int().min(1).max(365).optional().describe('Janela em dias até agora (padrão 30).'),
})

const OverviewOutput = z.object({
  account: z.object({ id: z.string(), platform: platformArg, handle: z.string(), kind: AccountKind, status: AccountStatus, ...ProfileFields }),
  period_days: z.number().int(),
  period_start: z.string(),
  period_end: z.string(),
  ...metricFields(['followers_start', 'followers_end', 'followers_change', 'median_views', 'views', 'likes', 'comments', 'engagement', 'median_engagement'] as const),
  posts: z.number().int().describe('Posts publicados no período.'),
  top_posts: z.array(PostSummary).describe('Os 3 melhores posts do período: por views no Instagram, por outlier de engajamento no LinkedIn.'),
  followers_by_day: z
    .array(
      z.object({
        day: z.string().describe('Dia de São Paulo (`YYYY-MM-DD`).'),
        followers: z.number(),
        net: z.number().nullable().describe('Seguidores ganhos (ou perdidos) desde o ponto anterior com dado.'),
        days_since_previous: z
          .number()
          .nullable()
          .describe('Dias desde o ponto anterior: acima de 1, faltou coleta e o líquido cobre mais de um dia.'),
      }),
    )
    .describe('Seguidores por dia (último snapshot do dia) e o líquido, só na rede da conta.'),
  // C2 — métricas oficiais do Instagram
  official: OfficialAccount.nullable(),
  followers_source: z
    .enum(['apify', 'official'])
    .nullable()
    .describe(
      'De onde veio `followers_end` (o snapshot mais recente): `official` = Instagram oficial; nula sem coleta. ' +
        '`followers_by_day` prefere o oficial dentro do dia, então o último ponto pode diferir alguns seguidores de `followers_end`.',
    ),
})

export const getAccountOverviewTool: ToolDef<typeof OverviewInput, typeof OverviewOutput> = {
  name: 'get_account_overview',
  title: 'Resumo de uma conta',
  description:
    'Use para avaliar como uma conta do Instagram ou do LinkedIn (a sua ou de um perfil de inspiração) foi no período: seguidores ' +
    'no início e no fim e a variação, posts publicados, mediana de views, somas de views, curtidas e comentários e ' +
    'os 3 melhores posts, e os seguidores por dia com o líquido (`followers_by_day`). Com o Instagram próprio conectado, `official` resume os insights oficiais do período (alcance, salvamentos, compartilhamentos, seguidores pelos posts, tempo assistido; até 48h de atraso). O LinkedIn não expõe views: as métricas de views vêm nulas (`not_exposed_by_platform`) e valem `engagement` e `median_engagement`.',
  input: OverviewInput,
  output: OverviewOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const days = args.period_days ?? 30
    return withUser(tc.deps.sql, ctx.userId, async (tx) => {
      const acc = await resolveAccountRef(tx, ctx, args.account, args.platform)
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
        from public.dashboard_summary(${acc.id}::uuid, ${from}::timestamptz, ${to}::timestamptz, ${acc.platform}::public.platform)
      `)
      const [m] = await tx.execute<{ median_views: string | null }>(dsql`
        select (percentile_cont(0.5) within group (order by p.views))::numeric as median_views
        from public.post p
        where p.account_id = ${acc.id}::uuid and p.company_id = ${ctx.companyId}::uuid
          and p.posted_at >= ${from}::timestamptz and p.posted_at < ${to}::timestamptz
      `)
      const [eng] =
        acc.platform === 'linkedin'
          ? await tx.execute<{ engagement: string | null; median_engagement: string | null }>(dsql`
              with s as (
                select public.post_score_metric(p.platform, p.views, p.likes, p.comments, p.shares) as v
                from public.post p
                where p.account_id = ${acc.id}::uuid and p.company_id = ${ctx.companyId}::uuid
                  and p.posted_at >= ${from}::timestamptz and p.posted_at < ${to}::timestamptz)
              select sum(v)::numeric as engagement, (percentile_cont(0.5) within group (order by v))::numeric as median_engagement
              from s where v is not null`)
          : [undefined]
      const top = await selectPostSummaries(tx, {
        companyId: ctx.companyId,
        where: [
          dsql`p.account_id = ${acc.id}::uuid`,
          dsql`p.posted_at >= ${from}::timestamptz and p.posted_at < ${to}::timestamptz`,
        ],
        sort: acc.platform === 'linkedin' ? 'outlier' : 'views',
        limit: 3,
      })

      const byDay = [
        ...(await tx.execute<{ day: string; followers: number; net: number | null; days_since_previous: number | null }>(dsql`
          select day::text as day, followers, net, days_since_previous
          from public.followers_daily(${acc.id}::uuid, ${from}::timestamptz, ${to}::timestamptz, ${acc.platform}::public.platform)
        `)),
      ].map((r) => ({ day: r.day, followers: r.followers, net: r.net, days_since_previous: r.days_since_previous }))

      // C2: resumo oficial só da conta própria do Instagram; fonte do último snapshot de seguidores.
      const official =
        acc.kind === 'own' && acc.platform === 'instagram' ? await readAccountOfficial(tx, acc.id, from, to) : null
      const [fsrc] = await tx.execute<{ source: 'apify' | 'official' }>(dsql`
        select source from public.account_snapshot
        where account_id = ${acc.id}::uuid and company_id = ${ctx.companyId}::uuid
          and followers is not null and captured_at < ${to}::timestamptz
        order by captured_at desc, id desc limit 1
      `)

      const start = s?.followers_start ?? null
      const end = s?.followers_now ?? null
      const change = start !== null && end !== null ? end - start : null
      const data = {
        account: {
          id: acc.id,
          platform: acc.platform,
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
        ...metricWithReason('median_views', acc.platform === 'linkedin' ? null : toNumber(m?.median_views), viewsReason(acc.platform)),
        ...metricWithReason('views', acc.platform === 'linkedin' ? null : toNumber(s?.views), viewsReason(acc.platform)),
        ...metricWithReason('engagement', toNumber(eng?.engagement)),
        ...metricWithReason('median_engagement', toNumber(eng?.median_engagement)),
        // Sem posts no período não há curtida a esconder: a soma só não existe.
        ...metricWithReason('likes', toNumber(s?.likes), (s?.posts ?? 0) === 0 ? 'not_provided' : 'hidden_by_account'),
        ...metricWithReason('comments', toNumber(s?.comments)),
        posts: s?.posts ?? 0,
        top_posts: top.map(({ cursorKey: _c, ...p }) => p),
        followers_by_day: byDay,
        official,
        followers_source: fsrc?.source ?? null,
      }

      const signed = (n: number | null) => (n === null ? 'desconhecida' : `${n > 0 ? '+' : ''}${fmtNumber(n)}`)
      const lines = [
        `@${acc.handle} (${NETWORK_PT[acc.platform]}) nos últimos ${days} dias: seguidores ${fmtNumber(start)} → ${fmtNumber(end)} (variação ${signed(change)}).`,
        ...followersByDayLine(byDay),
        ...(official ? [officialAccountLine(official)] : []),
        acc.platform === 'linkedin'
          ? `${data.posts} posts; mediana de engajamento ${fmtNumber(data.median_engagement)}; soma ${fmtNumber(data.engagement)} ` +
            `(curtidas + 2×comentários + 3×compartilhamentos; o LinkedIn não expõe views); ` +
            `${fmtNumber(data.likes)} curtidas, ${fmtNumber(data.comments)} comentários.`
          : `${data.posts} posts; mediana de ${fmtNumber(data.median_views)} views; somas: ${fmtNumber(data.views)} views, ` +
            `${fmtNumber(data.likes)} curtidas, ${fmtNumber(data.comments)} comentários.`,
        data.top_posts.length ? `Top 3 por ${acc.platform === 'linkedin' ? 'outlier de engajamento' : 'views'}:` : 'Nenhum post no período.',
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
  platform: platformArg,
  creator_id: z.string().nullable(),
  handle: z.string(),
  kind: AccountKind,
  status: AccountStatus,
  origin: Origin,
  origin_detail: z.string().nullable(),
})
const toAccountRef = (r: AccountRow): z.infer<typeof AccountRef> => ({
  id: r.id,
  platform: r.platform,
  creator_id: r.creatorId,
  handle: r.handle,
  kind: r.kind,
  status: r.status,
  origin: r.origin,
  origin_detail: r.originDetail,
})
const accountArg = z.string().min(1).describe('Conta: id, @ do Instagram ou link `/in/` do LinkedIn.')

const AddAccountInput = z.object({
  account: z
    .string()
    .min(1)
    .describe('@ do Instagram (com ou sem `@`), link do perfil do Instagram ou link `linkedin.com/in/…` do LinkedIn.'),
  kind: z.enum(['own', 'rival']).describe('`own` para a conta do próprio criador (só uma por rede), `rival` para um perfil de inspiração (alguém do nicho para acompanhar e comparar).'),
  creator: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Pessoa dona da conta (id ou nome, de `list_creators`), do mesmo `kind`. Omita: `own` usa a sua pessoa e `rival` ganha uma pessoa nova. ' +
        'Para a mesma pessoa em outra rede (ex.: o LinkedIn de um perfil de inspiração que já está no Instagram), passe a pessoa.',
    ),
})
const AddAccountOutput = z.object({ account: AccountRef, job_id: z.string() })

export const addAccountTool: ToolDef<typeof AddAccountInput, typeof AddAccountOutput> = {
  name: 'add_account',
  title: 'Adicionar conta',
  description:
    'Use quando o usuário pedir para acompanhar uma conta do Instagram (@ ou link) ou do LinkedIn (link ' +
    '`linkedin.com/in/…`): a própria (`own`, uma por rede) ou de um perfil de inspiração (`rival`). A rede vem do que for passado. ' +
    'Para ligar a conta a uma pessoa que já existe, passe `creator`. Cadastra e dispara a coleta completa dos ' +
    'posts (demora alguns minutos). Conta já cadastrada → `account_exists`; segunda conta própria na rede → ' +
    '`own_exists`; para atualizar, use `sync_account` (posts) ou `sync_profile` (foto, nome, bio e seguidores). ' +
    'A conta própria cadastrada aqui fica em modo limitado (coleta pública); a conexão oficial (métricas, comentários e ' +
    'publicação) a pessoa faz no app, em Conexões → Minhas redes.',
  input: AddAccountInput,
  output: AddAccountOutput,
  annotations: {},
  collects: true,
  async handler(ctx, args, tc) {
    const creatorId = args.creator
      ? (await withUser(tc.deps.sql, ctx.userId, (tx) => resolveCreatorRef(tx, ctx, args.creator!))).id
      : undefined
    const { account, jobId } = await addAccount(tc.deps, ctx, {
      input: args.account,
      kind: args.kind,
      ...(creatorId ? { creatorId } : {}),
    })
    return {
      summary: `Conta @${account.handle} (${NETWORK_PT[account.platform]}, ${KIND_PT[account.kind]}) cadastrada e coleta iniciada (id ${account.id}). ${jobQueuedLine(jobId)}`,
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

const SyncAccountInput = z.object({
  account: accountArg,
  full: z
    .boolean()
    .optional()
    .describe(
      'true = coleta completa: busca de novo os posts mais antigos, não só os recentes. Use quando faltarem posts ' +
        'antigos da conta (ex.: reels que nunca apareceram). Padrão false.',
    ),
})
const SyncAccountOutput = z.object({ account_id: z.string(), handle: z.string(), job_id: z.string() })

export const syncAccountTool: ToolDef<typeof SyncAccountInput, typeof SyncAccountOutput> = {
  name: 'sync_account',
  title: 'Sincronizar conta',
  description:
    'Use para atualizar agora os posts recentes e as métricas deles numa conta já cadastrada (sem esperar a coleta ' +
    'diária). Conta que nunca foi coletada recebe a coleta completa; com `full: true` a coleta completa vale para ' +
    'qualquer conta (se já houver uma em andamento, devolve o job dela). Não atualiza foto, nome, bio nem ' +
    'seguidores: para isso use `sync_profile`.',
  input: SyncAccountInput,
  output: SyncAccountOutput,
  annotations: {},
  collects: true,
  async handler(ctx, args, tc) {
    const acc = await withUser(tc.deps.sql, ctx.userId, (tx) => resolveAccountRef(tx, ctx, args.account))
    const { jobId } = args.full
      ? await ingestAccountNow(tc.deps, ctx, acc.id)
      : await syncAccountNow(tc.deps, ctx, acc.id)
    const what = args.full ? 'Coleta completa' : 'Sincronização'
    return {
      summary: `${what} de @${acc.handle} iniciada. ${jobQueuedLine(jobId)}`,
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
