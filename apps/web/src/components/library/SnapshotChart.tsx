'use client'

import { useId } from 'react'
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatCompact, formatDateTime, formatDay, TIME_ZONE } from '@/lib/format'
import { dailySnapshots } from '@/lib/official'
import type { PostSnapshotPoint } from '@/lib/queries/posts'

const SERIES = [
  { key: 'views', label: 'Views', color: 'var(--color-brand)' },
  { key: 'likes', label: 'Curtidas', color: 'var(--color-accent-blue)' },
  { key: 'comments', label: 'Comentários', color: 'var(--color-brand-orange)' },
] as const

type Point = { t: number; views: number | null; likes: number | null; comments: number | null }

const MAX_TICKS = 8
const spDay = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
const axisTick = { fill: 'var(--color-text-tertiary)', fontSize: 11, fontFamily: 'var(--font-mono)' }

/** Um tick por dia de SP (a primeira medição do dia), afinado para no máximo `MAX_TICKS`. */
function dayTicks(points: Point[]): number[] {
  const seen = new Set<string>()
  const firsts = points.filter((p) => {
    const day = spDay.format(p.t)
    if (seen.has(day)) return false
    seen.add(day)
    return true
  })
  if (firsts.length <= MAX_TICKS) return firsts.map((p) => p.t)
  const step = (firsts.length - 1) / (MAX_TICKS - 1)
  return Array.from({ length: MAX_TICKS }, (_, i) => firsts[Math.round(i * step)]!.t)
}

type TooltipPayload = { payload?: Point }

function ChartTooltip({ active, payload }: { active?: boolean; payload?: TooltipPayload[] }) {
  const point = payload?.[0]?.payload
  if (!active || !point) return null
  return (
    <div className="flex flex-col gap-1.5 rounded-sm border border-border-strong bg-popover px-3 py-2 shadow-overlay">
      <span className="text-caption text-text-secondary">{formatDateTime(new Date(point.t))}</span>
      {SERIES.map((s) => (
        <span key={s.key} className="flex items-center justify-between gap-4 text-caption text-text-primary">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-0.5 w-2.5 rounded-full" style={{ background: s.color }} />
            {s.label}
          </span>
          <span className="font-medium">{formatCompact(point[s.key])}</span>
        </span>
      ))}
    </div>
  )
}

/** Crescimento (mapa §4.2): views, curtidas e comentários por `post_snapshot`; medição nula vira lacuna. */
export function SnapshotChart({ snapshots }: { snapshots: PostSnapshotPoint[] }) {
  const titleId = useId()
  const fillId = `views-fill-${titleId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  // C2: um ponto por dia de SP, preferindo o oficial.
  const points: Point[] = dailySnapshots(snapshots).map((s) => ({
    t: Date.parse(s.captured_at),
    views: s.views,
    likes: s.likes,
    comments: s.comments,
  }))
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-5 rounded-lg border border-border bg-surface p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 id={titleId} className="text-body-lg font-medium text-text-primary">
            Crescimento
          </h2>
          <p className="text-caption text-text-secondary">Acumulado por dia desde a publicação</p>
        </div>
        <ul aria-label="Legenda do gráfico" className="flex flex-wrap items-center gap-4">
          {SERIES.map((s) => (
            <li key={s.key} className="inline-flex items-center gap-1.5 text-caption text-text-secondary">
              <span aria-hidden className="h-0.5 w-2.5 rounded-full" style={{ background: s.color }} />
              {s.label}
            </li>
          ))}
        </ul>
      </div>
      {points.length === 0 ? (
        <p className="grid h-40 place-items-center text-center text-sm text-text-tertiary">
          Ainda sem medições. A primeira chega na próxima atualização.
        </p>
      ) : (
        <div className="h-55 w-full" role="img" aria-label="Gráfico de views, curtidas e comentários por dia">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={points} margin={{ top: 8, right: 24, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-brand)" stopOpacity={0.14} />
                  <stop offset="100%" stopColor="var(--color-brand)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--color-border)" />
              <XAxis
                dataKey="t"
                type="number"
                scale="time"
                domain={['dataMin', 'dataMax']}
                ticks={dayTicks(points)}
                tickFormatter={(t: number) => formatDay(new Date(t))}
                tick={axisTick}
                tickLine={false}
                axisLine={{ stroke: 'var(--color-border-strong)' }}
                padding={{ left: 4, right: 4 }}
              />
              <YAxis
                tickFormatter={(v: number) => formatCompact(v)}
                tick={axisTick}
                tickLine={false}
                axisLine={false}
                width={56}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ stroke: 'var(--color-border-strong)' }} />
              <Area
                type="monotone"
                dataKey="views"
                name="Views"
                stroke="var(--color-brand)"
                strokeWidth={2}
                fill={`url(#${fillId})`}
                dot={false}
                isAnimationActive={false}
              />
              <Line type="monotone" dataKey="likes" name="Curtidas" stroke="var(--color-accent-blue)" strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="comments" name="Comentários" stroke="var(--color-brand-orange)" strokeWidth={2} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  )
}
