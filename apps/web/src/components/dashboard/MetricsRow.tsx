'use client'

import { Eye, Heart, MessageCircle, Sparkles, UsersRound } from 'lucide-react'
import type { ReactNode } from 'react'
import { MetricCard, PLATFORM_ICON, Skeleton } from '@/components/ui'
import { formatCompact, nullMetricHint } from '@/lib/format'
import { PLATFORM_LABEL, type PlatformFilter } from '@/lib/platform'
import { variation, type Audience, type DashboardSummary } from '@/lib/queries/dashboard'

/** "+384" / "−12": diferença absoluta com sinal. */
export function signedCompact(n: number): string {
  const text = formatCompact(Math.abs(n))
  return n < 0 ? `−${text}` : `+${text}`
}

/** No celular: cartão 2×2 compacto (p 14, valor 22). */
const CARD = 'max-md:gap-2 max-md:p-3.5 max-md:[&>div:nth-child(2)]:text-[22px]'

export type MetricsRowProps = {
  summary: DashboardSummary | null | undefined
  loading: boolean
  /** Coleta inicial em andamento: métricas nulas "aguardam a análise". */
  collecting: boolean
  /** "vs. 30 dias anteriores". */
  comparison: string
  /** Pontos da série de seguidores no período (com 1 só, ainda não há variação). */
  followerPoints: number
  /** Rede escolhida no seletor global; `null` = Todas. */
  platform?: PlatformFilter
  /** Seguidores por rede: só em "Todas" com mais de uma rede (um cartão por rede + o total). */
  audience?: Audience[]
}

function SkeletonGrid({ count }: { count: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="h-34 rounded-lg" />
      ))}
    </div>
  )
}

/** Indicadores (mapa §3): seguidores e somas do período, cada um com a variação vs. o período anterior. */
export function MetricsRow({ summary, loading, collecting, comparison, followerPoints, platform = null, audience }: MetricsRowProps) {
  if (loading) return <SkeletonGrid count={audience ? 6 : 4} />
  const s = summary ?? null
  const empty = collecting ? 'Aguardando a análise dos posts' : 'Sem dados no período'

  const followersCard = (label: string, groupLabel: string, now: number | null, start: number | null, icon: typeof UsersRound) => {
    const singlePoint = now !== null && now === start && followerPoints < 2
    const delta = singlePoint ? null : variation(now, start)
    const hint: ReactNode =
      now === null
        ? empty
        : singlePoint
          ? 'Variação após 2 coletas'
          : start === null
            ? undefined
            : <span className="max-md:hidden">{`${signedCompact(now - start)} no período`}</span>
    return (
      <div key={groupLabel} role="group" aria-label={groupLabel} className="flex min-w-0">
        <MetricCard label={label} icon={icon} value={now} delta={delta} hint={hint} nullHint={empty} className={CARD} />
      </div>
    )
  }

  const engagement = platform === 'linkedin'
  // Mesma métrica do score do LinkedIn: curtidas + 2 comentários + 3 compartilhamentos.
  const weighted = (l: number | null, c: number | null, sh: number | null) =>
    l === null && c === null && sh === null ? null : (l ?? 0) + 2 * (c ?? 0) + 3 * (sh ?? 0)
  const sums = [
    engagement
      ? {
          label: 'Engajamento no período',
          value: weighted(s?.likes ?? null, s?.comments ?? null, s?.shares ?? null),
          prev: weighted(s?.prev_likes ?? null, s?.prev_comments ?? null, s?.prev_shares ?? null),
          icon: Sparkles,
          metric: 'engagement',
        }
      : { label: 'Views no período', value: s?.views ?? null, prev: s?.prev_views ?? null, icon: Eye, metric: 'views' },
    { label: 'Curtidas no período', value: s?.likes ?? null, prev: s?.prev_likes ?? null, icon: Heart, metric: 'likes' },
    {
      label: 'Comentários no período',
      value: s?.comments ?? null,
      prev: s?.prev_comments ?? null,
      icon: MessageCircle,
      metric: 'comments',
    },
  ] as const

  const sumCards = sums.map((m) => {
    const delta = variation(m.value, m.prev)
    return (
      <div key={m.label} role="group" aria-label={m.label} className="flex min-w-0">
        <MetricCard
          label={m.label}
          icon={m.icon}
          value={m.value}
          delta={delta}
          hint={
            m.value === null ? empty : delta === null ? undefined : <span className="max-md:hidden">{comparison}</span>
          }
          className={CARD}
          nullHint={collecting ? empty : m.metric === 'likes' && s?.posts ? nullMetricHint('likes') : empty}
        />
      </div>
    )
  })

  if (audience && audience.length > 1) {
    return (
      <div className="flex flex-col gap-3 md:gap-4">
        <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-3">
          {audience.map((a) =>
            followersCard(
              `Seguidores no ${PLATFORM_LABEL[a.platform]}`,
              `Seguidores · ${PLATFORM_LABEL[a.platform]}`,
              a.followers_now,
              a.followers_start,
              PLATFORM_ICON[a.platform],
            ),
          )}
          {followersCard('Seguidores no total', 'Seguidores · Total', s?.followers_now ?? null, s?.followers_start ?? null, UsersRound)}
        </div>
        <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-3">{sumCards}</div>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
      {followersCard('Seguidores', 'Seguidores', s?.followers_now ?? null, s?.followers_start ?? null, UsersRound)}
      {sumCards}
    </div>
  )
}
