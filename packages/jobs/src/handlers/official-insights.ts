import { mediaMetricsFor, OfficialApiError, toPostMetrics, type IgMedia, type InstagramOfficial } from '@repo/integrations'
import { OFFICIAL_MEDIA_LIMIT, OFFICIAL_USAGE_STOP_PCT, OFFICIAL_WINDOW_DAYS } from '../config.js'
import { getConnectionToken, reportConnectionFailure, safeErrorText } from '../connections/store.js'
import type { JobDeps } from '../deps.js'

/**
 * Métricas oficiais do Instagram (C2): lê os insights da conta `own` de Instagram
 * conectada e grava `account_snapshot`/`post_snapshot` com `source = 'official'`
 * e as métricas do post (o oficial vence o Apify por 72 h, ver `upsertPosts`).
 * Rotina de fundo, sem linha em `job`: o log e o `last_error` da conexão contam o
 * que deu errado. Um snapshot oficial por post e por dia de São Paulo: retry no
 * mesmo dia só refaz o que faltou.
 */

export const INSIGHTS_SCOPE = 'instagram_business_manage_insights'

export type OfficialInsightsData = { companyId: string; accountId: string }

export type OfficialInsightsResult = {
  outcome: 'done' | 'skipped' | 'stopped' | 'connection_failed'
  /** Mídias com snapshot gravado nesta rodada. */
  written: number
  /** Mídias puladas: sem post na biblioteca, já gravadas hoje, story/anúncio, sem suporte. */
  skipped: number
  /** Mídias não tentadas porque a conta parou por hoje (cota). */
  remaining: number
}

const DAY = 86_400_000
/** `error_subcode` da Graph para mídia publicada antes da conversão para conta profissional. */
const MEDIA_BEFORE_CONVERSION = '2108006'

class StopToday extends Error {}

export async function officialInsights(deps: JobDeps, data: OfficialInsightsData): Promise<OfficialInsightsResult> {
  const { sql } = deps
  const result: OfficialInsightsResult = { outcome: 'done', written: 0, skipped: 0, remaining: 0 }
  const skip = (why: string): OfficialInsightsResult => {
    console.log(`official_insights: conta ${data.accountId} pulada (${why})`)
    return { ...result, outcome: 'skipped' }
  }

  const [acc] = await sql<{ handle: string }[]>`
    select handle from public.account
    where id = ${data.accountId} and company_id = ${data.companyId}
      and kind = 'own' and platform = 'instagram' and status = 'active'`
  if (!acc) return skip('conta não é own/instagram/active')
  const factory = deps.connections?.instagram?.client
  if (!factory) return skip('Instagram oficial não configurado')
  const token = await getConnectionToken(sql, data.accountId, 'instagram')
  if (!token) return skip('sem conexão ativa')
  if (!token.scopes.includes(INSIGHTS_SCOPE)) return skip(`sem o escopo ${INSIGHTS_SCOPE}`)

  const ig = factory(token.accessToken)
  const now = deps.now()
  const nowIso = now.toISOString()
  const sameDay = sql`(captured_at at time zone 'America/Sao_Paulo')::date = (${nowIso}::timestamptz at time zone 'America/Sao_Paulo')::date`

  /** Erro de conexão (auth/permission) ou de cota: decide se a rodada acaba aqui. */
  const connectionOrQuota = async (err: unknown): Promise<OfficialInsightsResult | null> => {
    if (!(err instanceof OfficialApiError)) return null
    if (err.kind === 'auth' || err.kind === 'permission') {
      await reportConnectionFailure(sql, token.connectionId, err)
      console.warn(`official_insights: conexão de @${acc.handle} falhou: ${safeErrorText(err)}`)
      return { ...result, outcome: 'connection_failed' }
    }
    if (err.kind === 'rate_limited') {
      console.warn(`official_insights: limite da Meta em @${acc.handle}; continua amanhã`)
      return { ...result, outcome: 'stopped' }
    }
    return null
  }
  const checkUsage = (client: InstagramOfficial) => {
    const u = client.usage()
    const pct = Math.max(u.appPct ?? 0, u.bucPct ?? 0)
    if (pct >= OFFICIAL_USAGE_STOP_PCT) throw new StopToday(`uso da cota em ${pct}%`)
  }

  let media: IgMedia[]
  try {
    const stats = await ig.getProfileStats()
    const [already] = await sql`
      select 1 from public.account_snapshot
      where account_id = ${data.accountId} and source = 'official' and ${sameDay} limit 1`
    if (!already) {
      await sql`
        insert into public.account_snapshot
          (company_id, account_id, captured_at, source, followers, following, post_count, display_name, platform_data)
        values (${data.companyId}, ${data.accountId}, ${nowIso}, 'official', ${stats.followers}, ${stats.follows},
          ${stats.mediaCount}, ${stats.name}, ${JSON.stringify({ source: "official", ig_user_id: stats.userId })}::jsonb)`
    }
    checkUsage(ig)
    media = await ig.listRecentMedia(token.externalUserId, OFFICIAL_MEDIA_LIMIT)
    checkUsage(ig)
  } catch (err) {
    if (err instanceof StopToday) {
      console.warn(`official_insights: @${acc.handle} parou por hoje (${err.message})`)
      return { ...result, outcome: 'stopped' }
    }
    const end = await connectionOrQuota(err)
    if (end) return end
    throw err
  }

  const since = now.getTime() - OFFICIAL_WINDOW_DAYS * DAY
  const inWindow = media.filter((m) => m.timestamp.getTime() >= since)
  if (media.length >= OFFICIAL_MEDIA_LIMIT && inWindow.length === media.length) {
    console.warn(`official_insights: limite de ${OFFICIAL_MEDIA_LIMIT} atingido em @${acc.handle}`)
  }

  let transient: unknown = null
  for (let i = 0; i < inWindow.length; i++) {
    const m = inWindow[i]!
    const metrics = mediaMetricsFor(m)
    if (!metrics) {
      result.skipped++
      continue
    }
    const [post] = await sql<{ id: string; done: boolean }[]>`
      select p.id, exists (
        select 1 from public.post_snapshot s
        where s.post_id = p.id and s.source = 'official' and ${sameDay}
      ) as done
      from public.post p
      where p.company_id = ${data.companyId} and p.account_id = ${data.accountId}
        and p.platform = 'instagram' and p.external_id = ${m.shortcode}`
    // Sem post: o sync do Apify descobre e analisa; o oficial pega no dia seguinte.
    if (!post || post.done) {
      result.skipped++
      continue
    }
    try {
      const v = toPostMetrics(await ig.getMediaInsights(m.id, metrics))
      await sql.begin(async (tx) => {
        await tx`
          insert into public.post_snapshot
            (company_id, post_id, captured_at, source, views, likes, comments, shares, reach, saves, reposts,
             follows, profile_visits, avg_watch_ms, total_watch_ms, skip_rate)
          values (${data.companyId}, ${post.id}, ${nowIso}, 'official', ${v.views}, ${v.likes}, ${v.comments}, ${v.shares},
            ${v.reach}, ${v.saves}, ${v.reposts}, ${v.follows}, ${v.profileVisits}, ${v.avgWatchMs}, ${v.totalWatchMs},
            ${v.skipRate})`
        await tx`
          update public.post set
            views = coalesce(${v.views}, views), likes = coalesce(${v.likes}, likes),
            comments = coalesce(${v.comments}, comments), shares = coalesce(${v.shares}, shares),
            official_metrics_at = ${nowIso}, metrics_updated_at = ${nowIso}
          where id = ${post.id}`
      })
      result.written++
      checkUsage(ig)
    } catch (err) {
      if (err instanceof StopToday) {
        result.remaining = inWindow.length - i - 1
        console.warn(`official_insights: @${acc.handle} parou por hoje (${err.message}); faltaram ${result.remaining} mídias`)
        return { ...result, outcome: 'stopped' }
      }
      // Mídia de antes da conversão para conta profissional: a Graph responde 10/2108006
      // (permissão), mas é problema da mídia, não da conexão.
      const beforeConversion = err instanceof OfficialApiError && err.code === '10' && err.subcode === MEDIA_BEFORE_CONVERSION
      const end = beforeConversion ? null : await connectionOrQuota(err)
      if (end) {
        end.remaining = inWindow.length - i - 1
        return end
      }
      if (beforeConversion || (err instanceof OfficialApiError && (err.kind === 'invalid' || err.kind === 'not_found'))) {
        // Mídia de antes da conta profissional, apagada ou sem suporte à métrica.
        result.skipped++
        continue
      }
      if (err instanceof OfficialApiError && err.kind === 'transient') {
        transient = err
        continue
      }
      throw err
    }
  }
  // O pg-boss refaz: as mídias gravadas hoje são puladas, só o que faltou é lido de novo.
  if (transient) throw new Error(`official_insights: falha transitória em @${acc.handle}: ${safeErrorText(transient)}`)
  return result
}
