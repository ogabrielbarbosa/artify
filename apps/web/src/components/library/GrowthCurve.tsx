'use client'

import { useId } from 'react'
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts'
import { Skeleton } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatCompact } from '@/lib/format'
import type { GrowthMissing, PostGrowthPoint } from '@/lib/queries/posts'

const MISSING_TEXT: Record<GrowthMissing, string> = {
  not_reached: 'ainda não',
  no_snapshot: 'sem coleta',
  metric_null: '—',
}

const ratioFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

/** "1,6x"; verde a partir de 1,5 e vermelho abaixo de 0,5 (como os tiers do outlier). */
export function ratioText(ratio: number): string {
  return `${ratioFormat.format(ratio)}x`
}

const ratioTone = (ratio: number) => (ratio >= 1.5 ? 'text-success' : ratio < 0.5 ? 'text-error' : 'text-text-secondary')

const axisTick = { fill: 'var(--color-text-tertiary)', fontSize: 11, fontFamily: 'var(--font-mono)' }

/** Curva do post em 1/3/7/14/28 dias contra a mediana da conta na mesma idade (C1). */
export function GrowthCurve({ points }: { points: PostGrowthPoint[] | undefined }) {
  const titleId = useId()
  const reachedAny = points?.some((p) => p.missing !== 'not_reached') ?? false
  const chartData = (points ?? []).map((p) => ({ label: `${p.day}d`, value: p.value, baseline: p.baseline_median }))
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-6"
    >
      <div className="flex flex-col gap-0.5">
        <h2 id={titleId} className="text-body-lg font-medium text-text-primary">
          Curva de crescimento
        </h2>
        <p className="text-caption text-text-secondary">Comparada à mediana da conta na mesma idade</p>
      </div>
      {!points ? (
        <Skeleton className="h-32 w-full" />
      ) : points.length === 0 ? (
        <p className="text-sm text-text-tertiary">Post sem data de publicação: não dá para montar a curva.</p>
      ) : (
        <>
          {reachedAny && (
            <div className="h-24 w-full" role="img" aria-label="Linha do post e da mediana da conta por idade">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 8, right: 16, bottom: 0, left: 16 }}>
                  <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} />
                  <Tooltip
                    formatter={(v, name) => [formatCompact(typeof v === 'number' ? v : null), name === 'value' ? 'Post' : 'Mediana da conta']}
                    cursor={{ stroke: 'var(--color-border-strong)' }}
                  />
                  <Line type="monotone" dataKey="baseline" stroke="var(--color-text-tertiary)" strokeDasharray="4 4" strokeWidth={1.5} dot={false} connectNulls isAnimationActive={false} />
                  <Line type="monotone" dataKey="value" stroke="var(--color-brand)" strokeWidth={2} dot={{ r: 3 }} connectNulls isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          <table className="w-full table-fixed text-center">
            <thead>
              <tr>
                {points.map((p) => (
                  <th key={p.day} scope="col" className="pb-1 text-caption font-medium text-text-tertiary">
                    {p.day}d
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {points.map((p) => (
                  <td key={p.day} className="text-sm font-medium text-text-primary">
                    {p.missing ? <span className="font-normal text-text-tertiary">{MISSING_TEXT[p.missing]}</span> : formatCompact(p.value)}
                    {p.source === 'official' && (
                      <span className="ml-1 rounded-pill bg-muted px-1.5 py-0.5 align-middle text-caption font-normal text-text-secondary">
                        oficial
                      </span>
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                {points.map((p) => (
                  <td key={p.day} className="text-caption">
                    {p.ratio === null ? (
                      <span className="text-text-tertiary">—</span>
                    ) : (
                      <span className={cn('font-medium', ratioTone(p.ratio))}>{ratioText(p.ratio)}</span>
                    )}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </>
      )}
    </section>
  )
}
