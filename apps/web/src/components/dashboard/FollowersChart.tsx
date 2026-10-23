'use client'

import { ChartLine } from 'lucide-react'
import { useId } from 'react'
import { Area, Bar, CartesianGrid, Cell, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { PLATFORM_LABEL, type Platform } from '@/lib/platform'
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

function ticks(days: string[]): string[] {
  if (days.length <= MAX_TICKS) return days
  const step = (days.length - 1) / (MAX_TICKS - 1)
  return Array.from({ length: MAX_TICKS }, (_, i) => days[Math.round(i * step)]!)
}

/** Uma linha por rede (Todas com mais de uma rede); a rede única usa a chave `followers`. */
const PLATFORM_COLOR: Record<Platform, string> = { instagram: 'var(--color-brand)', linkedin: 'var(--color-accent-blue)' }
type Row = { day: string; net?: number | null; netDays?: number | null } & Partial<Record<Platform | 'followers', number>>

const integer = new Intl.NumberFormat('pt-BR')

/** "+37 no dia", "+52 em 2 dias", "−12 no dia" (o líquido cobre mais de um dia quando faltou coleta). */
export function netLabel(net: number, days: number | null): string {
  const sign = net > 0 ? '+' : net < 0 ? '−' : ''
  const span = days !== null && days > 1 ? `em ${days} dias` : 'no dia'
  return `${sign}${integer.format(Math.abs(net))} ${span}`
}

/** Linhas do gráfico por dia: uma chave por rede com mais de uma rede; senão `followers` com o líquido do dia. */
export function followerRows(pts: FollowersPoint[]): { rows: Row[]; series: Platform[]; multi: boolean } {
  const series = (['instagram', 'linkedin'] as const).filter((pl) => pts.some((p) => p.platform === pl))
  const multi = series.length > 1
  const rows = new Map<string, Row>()
  for (const p of pts) {
    const row = rows.get(p.day) ?? { day: p.day }
    if (multi && p.platform) {
      row[p.platform] = p.followers
    } else {
      row.followers = p.followers
      row.net = p.net
      row.netDays = p.days_since_previous
    }
    rows.set(p.day, row)
  }
  return { rows: [...rows.values()].sort((a, b) => a.day.localeCompare(b.day)), series, multi }
}

function ChartTooltip({ active, payload, series }: { active?: boolean; payload?: { payload?: Row }[]; series: Platform[] }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  return (
    <div className="flex flex-col gap-1 rounded-sm border border-border-strong bg-popover px-3 py-2 shadow-overlay">
      <span className="text-caption text-text-secondary">{formatDay(dayDate(p.day))}</span>
      {series.length > 0 ? (
        series.map(
          (pl) =>
            p[pl] !== undefined && (
              <span key={pl} className="text-caption font-medium text-text-primary">
                {PLATFORM_LABEL[pl]}: {formatCompact(p[pl]!)} seguidores
              </span>
            ),
        )
      ) : (
        <>
          <span className="text-caption font-medium text-text-primary">{formatCompact(p.followers ?? 0)} seguidores</span>
          {p.net !== null && p.net !== undefined && (
            <span className={cn('text-caption font-medium', p.net < 0 ? 'text-error' : 'text-success')}>
              {netLabel(p.net, p.netDays ?? null)}
            </span>
          )}
        </>
      )}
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
  const { rows: data, series, multi } = followerRows(points ?? [])
  const lines = multi ? series : []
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
      description={<span className="hidden md:inline">Um ponto por coleta diária{multi ? ', uma linha por rede' : ', barras com o líquido do dia'} · {span}</span>}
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
        <div className="flex flex-col gap-2">
        {multi && (
          <ul aria-label="Legenda do gráfico" className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            {lines.map((pl) => (
              <li key={pl} className="inline-flex items-center gap-1.5 text-caption text-text-secondary">
                <span aria-hidden className="size-2.5 rounded-[2px]" style={{ background: PLATFORM_COLOR[pl] }} />
                {PLATFORM_LABEL[pl]}
              </li>
            ))}
          </ul>
        )}
        <div className="h-36 w-full md:h-72" role="img" aria-label={`Gráfico de seguidores por dia, ${span}`}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-brand)" stopOpacity={0.18} />
                  <stop offset="100%" stopColor="var(--color-brand)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--color-border)" />
              <XAxis
                dataKey="day"
                ticks={ticks(data.map((r) => r.day))}
                tickFormatter={(d: string) => formatDay(dayDate(d))}
                tick={axisTick}
                tickLine={false}
                axisLine={false}
              />
              {!multi && <YAxis yAxisId="net" orientation="right" hide domain={[(min: number) => Math.min(min, 0), (max: number) => Math.max(max, 0) * 3]} />}
              <YAxis
                yAxisId="followers"
                domain={['auto', 'auto']}
                tickFormatter={(v: number) => formatCompact(v)}
                tick={axisTick}
                tickLine={false}
                axisLine={false}
                width={64}
              />
              <Tooltip content={<ChartTooltip series={lines} />} cursor={{ stroke: 'var(--color-border-strong)' }} />
              {multi ? (
                lines.map((pl) => (
                  <Area
                    key={pl}
                    yAxisId="followers"
                    type="monotone"
                    dataKey={pl}
                    name={PLATFORM_LABEL[pl]}
                    stroke={PLATFORM_COLOR[pl]}
                    strokeWidth={2}
                    fill="none"
                    connectNulls
                    dot={false}
                    activeDot={{ r: 4, fill: PLATFORM_COLOR[pl] }}
                    isAnimationActive={false}
                  />
                ))
              ) : (
                [
                  <Bar key="net" yAxisId="net" dataKey="net" name="Líquido do dia" barSize={6} isAnimationActive={false}>
                    {data.map((r) => (
                      <Cell key={r.day} fill={(r.net ?? 0) < 0 ? 'var(--color-error)' : 'var(--color-success)'} fillOpacity={0.5} />
                    ))}
                  </Bar>,
                  <Area
                  key="followers"
                  yAxisId="followers"
                  type="monotone"
                  dataKey="followers"
                  stroke="var(--color-brand)"
                  strokeWidth={2}
                  fill={`url(#${fillId})`}
                  dot={false}
                  activeDot={{ r: 4, fill: 'var(--color-brand)' }}
                  isAnimationActive={false}
                />,
                ]
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        </div>
      )}
    </Panel>
  )
}
