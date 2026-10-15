'use client'

import { ChartLine } from 'lucide-react'
import { useId } from 'react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatDelta, Skeleton } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatCompact, formatDay } from '@/lib/format'
import { variation, type FollowersPoint } from '@/lib/queries/dashboard'
import { signedCompact } from './MetricsRow'
import { Panel } from './Panel'

const axisTick = { fill: 'var(--color-text-tertiary)', fontSize: 11, fontFamily: 'var(--font-mono)' }
const MAX_TICKS = 5

/** `YYYY-MM-DD` (dia de SP) → meio-dia em SP, para formatar sem escorregar de dia. */
const dayDate = (day: string) => new Date(`${day}T12:00:00-03:00`)

function ticks(points: FollowersPoint[]): string[] {
  if (points.length <= MAX_TICKS) return points.map((p) => p.day)
  const step = (points.length - 1) / (MAX_TICKS - 1)
  return Array.from({ length: MAX_TICKS }, (_, i) => points[Math.round(i * step)]!.day)
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: { payload?: FollowersPoint }[] }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  return (
    <div className="flex flex-col gap-1 rounded-sm border border-border-strong bg-popover px-3 py-2 shadow-overlay">
      <span className="text-caption text-text-secondary">{formatDay(dayDate(p.day))}</span>
      <span className="text-caption font-medium text-text-primary">{formatCompact(p.followers)} seguidores</span>
    </div>
  )
}

export type FollowersChartProps = {
  points: FollowersPoint[] | undefined
  loading: boolean
  followersNow: number | null
  followersStart: number | null
  /** "últimos 30 dias". */
  span: string
  className?: string
}

/** Seguidores ao longo do tempo: um ponto por dia de coleta (`followers_series`). */
export function FollowersChart({ points, loading, followersNow, followersStart, span, className }: FollowersChartProps) {
  const fillId = `followers-fill-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const data = points ?? []
  const delta = data.length < 2 ? null : variation(followersNow, followersStart)
  const diff = followersNow !== null && followersStart !== null && data.length >= 2 ? followersNow - followersStart : null

  const aside =
    followersNow !== null && data.length >= 2 ? (
      <div className="hidden flex-col items-end gap-0.5 md:flex">
        <span className="font-display text-h3 font-medium text-text-primary">{formatCompact(followersNow)}</span>
        {diff !== null && delta !== null && (
          <span className={cn('text-caption font-medium', diff < 0 ? 'text-error' : 'text-success')}>
            {signedCompact(diff)} · {formatDelta(delta)}
          </span>
        )}
      </div>
    ) : undefined

  return (
    <Panel
      title="Seguidores ao longo do tempo"
      description={<span className="hidden md:inline">Um ponto por coleta diária · {span}</span>}
      aside={aside}
      className={className}
    >
      {loading ? (
        <Skeleton className="h-36 w-full md:h-72" />
      ) : data.length < 2 ? (
        <div className="grid h-36 place-items-center rounded-md border border-border bg-bg md:h-72">
          <div className="flex flex-col items-center gap-2 px-4 text-center">
            <ChartLine aria-hidden className="size-4.5 text-text-secondary" />
            <p className="text-sm font-medium text-text-primary">
              {data.length === 1 ? 'Primeiro ponto coletado' : 'Nenhuma coleta neste período'}
            </p>
            <p className="text-caption text-text-secondary">A curva aparece a partir da próxima coleta diária.</p>
          </div>
        </div>
      ) : (
        <div className="h-36 w-full md:h-72" role="img" aria-label={`Gráfico de seguidores por dia, ${span}`}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-brand)" stopOpacity={0.18} />
                  <stop offset="100%" stopColor="var(--color-brand)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--color-border)" />
              <XAxis
                dataKey="day"
                ticks={ticks(data)}
                tickFormatter={(d: string) => formatDay(dayDate(d))}
                tick={axisTick}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                domain={['auto', 'auto']}
                tickFormatter={(v: number) => formatCompact(v)}
                tick={axisTick}
                tickLine={false}
                axisLine={false}
                width={64}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ stroke: 'var(--color-border-strong)' }} />
              <Area
                type="monotone"
                dataKey="followers"
                stroke="var(--color-brand)"
                strokeWidth={2}
                fill={`url(#${fillId})`}
                dot={false}
                activeDot={{ r: 4, fill: 'var(--color-brand)' }}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </Panel>
  )
}
