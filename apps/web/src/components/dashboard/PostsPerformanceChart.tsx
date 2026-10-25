'use client'

import { ChartColumn } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { OutlierBadge, Skeleton } from '@/components/ui'
import { formatCompact, formatDay } from '@/lib/format'
import { LABELS, type OutlierTier } from '@/lib/labels'
import { useIsMobile } from '@/lib/use-is-mobile'
import type { PerformancePost } from '@/lib/queries/dashboard'
import { postHref } from '@/components/library/PostCard'
import { Panel } from './Panel'

/** Escala de outlier dos tokens: de viral (mais forte) a abaixo da média (mais apagado). */
export const TIER_COLOR: Record<OutlierTier | 'none', string> = {
  viral: 'var(--color-outlier-viral)',
  hit: 'var(--color-outlier-hit)',
  above_average: 'var(--color-outlier-above)',
  average: 'var(--color-outlier-average)',
  below_average: 'var(--color-outlier-below)',
  none: 'var(--color-border-strong)',
}

const LEGEND: (OutlierTier | 'none')[] = ['viral', 'hit', 'above_average', 'average', 'below_average', 'none']
const axisTick = { fill: 'var(--color-text-tertiary)', fontSize: 11, fontFamily: 'var(--font-mono)' }

type Bar = PerformancePost & { label: string }

function ChartTooltip({ active, payload }: { active?: boolean; payload?: { payload?: Bar }[] }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  return (
    <div className="flex flex-col gap-1.5 rounded-sm border border-border-strong bg-popover px-3 py-2 shadow-overlay">
      <span className="text-caption text-text-secondary">{p.label}</span>
      <span className="text-caption font-medium text-text-primary">{formatCompact(p.value)} {p.score_metric === 'engagement' ? 'de engajamento' : 'views'}</span>
      <OutlierBadge tier={p.outlier_tier} score={p.outlier_score} size="sm" />
    </div>
  )
}

/** Desempenho dos posts: views (ou engajamento, no LinkedIn) por post publicado no período, cada barra na cor da faixa de outlier. */
export function PostsPerformanceChart({ posts, loading }: { posts: PerformancePost[] | undefined; loading: boolean }) {
  const router = useRouter()
  const mobile = useIsMobile()
  const data: Bar[] = (posts ?? []).map((p) => ({ ...p, label: formatDay(p.posted_at) }))
  // O recharts passa ao tickFormatter o índice do tick visível (não o da barra): rótulo pelo id.
  const labelById = new Map(data.map((p) => [p.id, p.label]))
  const peak = data.reduce<number | null>((max, p) => (p.value !== null && (max === null || p.value > max) ? p.value : max), null)
  const tiers = new Set(data.map((p) => p.outlier_tier ?? 'none'))
  const hasEng = data.some((p) => p.score_metric === 'engagement')
  const hasViews = data.some((p) => p.score_metric === 'views')
  const metricText = hasEng && hasViews ? 'Views (Instagram) ou engajamento (LinkedIn)' : hasEng ? 'Engajamento' : 'Views'
  const legend = LEGEND.filter((t) => t !== 'none' || tiers.has('none'))

  return (
    <Panel
      title="Desempenho dos posts"
      description={data.length > 0 ? `${metricText} por post publicado no período, coloridas pela faixa de outlier` : undefined}
      aside={
        data.length > 0 ? (
          <ul aria-label="Legenda do gráfico" className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            {legend.map((t) => (
              <li key={t} className="inline-flex items-center gap-1.5 text-caption text-text-secondary">
                <span aria-hidden className="size-2.5 rounded-[2px] border border-border" style={{ background: TIER_COLOR[t] }} />
                {LABELS.outlierTier[t]}
              </li>
            ))}
          </ul>
        ) : undefined
      }
    >
      {loading ? (
        <Skeleton className="h-60 w-full" />
      ) : data.length === 0 ? (
        <div className="grid h-60 place-items-center border-b border-border-strong">
          <div className="flex flex-col items-center gap-2.5 text-center">
            <ChartColumn aria-hidden className="size-4.5 text-text-secondary" />
            <p className="text-sm font-medium text-text-secondary">Nenhum post publicado neste período</p>
          </div>
        </div>
      ) : (
        <div className="h-60 w-full" role="img" aria-label={`Gráfico de ${metricText.toLowerCase()} por post publicado no período`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 24, right: 0, bottom: 0, left: 0 }} barCategoryGap="20%">
              <CartesianGrid vertical={false} stroke="var(--color-border)" />
              <XAxis dataKey="id" tickFormatter={(id: string) => labelById.get(id) ?? ''} tick={axisTick} tickLine={false} axisLine={false} minTickGap={24} />
              <YAxis tickFormatter={(v: number) => formatCompact(v)} tick={axisTick} tickLine={false} axisLine={false} width={mobile ? 44 : 64} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: 'var(--color-surface-subtle)' }} />
              <Bar
                dataKey="value"
                radius={[4, 4, 0, 0]}
                maxBarSize={56}
                isAnimationActive={false}
                cursor="pointer"
                onClick={(entry: { payload?: Bar }) => entry.payload && router.push(postHref(entry.payload.id))}
              >
                {data.map((p) => (
                  <Cell key={p.id} fill={TIER_COLOR[p.outlier_tier ?? 'none']} />
                ))}
                <LabelList
                  dataKey="value"
                  content={(props: { x?: unknown; y?: unknown; width?: unknown; value?: unknown }) => {
                    const { x, y, width, value } = props
                    if (typeof value !== 'number' || value !== peak) return null
                    return (
                      <text
                        x={Number(x) + Number(width) / 2}
                        y={Number(y) - 8}
                        textAnchor="middle"
                        fill="var(--color-brand)"
                        fontSize={11}
                        fontWeight={600}
                      >
                        {formatCompact(value)}
                      </text>
                    )
                  }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Panel>
  )
}
