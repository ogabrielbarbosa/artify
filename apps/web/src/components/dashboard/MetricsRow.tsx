'use client'

import { Eye, Heart, MessageCircle, UsersRound } from 'lucide-react'
import type { ReactNode } from 'react'
import { MetricCard, Skeleton } from '@/components/ui'
import { formatCompact, nullMetricHint } from '@/lib/format'
import { variation, type DashboardSummary } from '@/lib/queries/dashboard'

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
}

/** Indicadores (mapa §3): seguidores e somas do período, cada um com a variação vs. o período anterior. */
export function MetricsRow({ summary, loading, collecting, comparison, followerPoints }: MetricsRowProps) {
  if (loading) {
    return (
      <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-34 rounded-lg" />
        ))}
      </div>
    )
  }
  const s = summary ?? null
  const empty = collecting ? 'Aguardando a análise dos posts' : 'Sem dados no período'

  const followersNow = s?.followers_now ?? null
  const followersStart = s?.followers_start ?? null
  const singlePoint = followersNow !== null && followersNow === followersStart && followerPoints < 2
  const followersDelta = singlePoint ? null : variation(followersNow, followersStart)
  const followersHint: ReactNode =
    followersNow === null
      ? empty
      : singlePoint
        ? 'Variação após 2 coletas'
        : followersStart === null
          ? undefined
          : <span className="max-md:hidden">{`${signedCompact(followersNow - followersStart)} no período`}</span>

  const sums = [
    { label: 'Views no período', value: s?.views ?? null, prev: s?.prev_views ?? null, icon: Eye, metric: 'views' },
    { label: 'Curtidas no período', value: s?.likes ?? null, prev: s?.prev_likes ?? null, icon: Heart, metric: 'likes' },
    {
      label: 'Comentários no período',
      value: s?.comments ?? null,
      prev: s?.prev_comments ?? null,
      icon: MessageCircle,
      metric: 'comments',
    },
  ] as const

  return (
    <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
      <div role="group" aria-label="Seguidores" className="flex min-w-0">
        <MetricCard
          label="Seguidores"
          icon={UsersRound}
          value={followersNow}
          delta={followersDelta}
          hint={followersHint}
          nullHint={empty}
          className={CARD}
        />
      </div>
      {sums.map((m) => {
        const delta = variation(m.value, m.prev)
        return (
          <div key={m.label} role="group" aria-label={m.label} className="flex min-w-0">
            <MetricCard
              label={m.label}
              icon={m.icon}
              value={m.value}
              delta={delta}
              hint={m.value === null ? empty : delta === null ? undefined : <span className="max-md:hidden">{comparison}</span>}
              className={CARD}
              nullHint={collecting ? empty : m.metric === 'likes' && s?.posts ? nullMetricHint('likes') : empty}
            />
          </div>
        )
      })}
    </div>
  )
}
