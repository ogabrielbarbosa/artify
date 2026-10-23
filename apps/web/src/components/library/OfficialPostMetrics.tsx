'use client'

import { useId } from 'react'
import { MetricCard } from '@/components/ui'
import { formatRelative } from '@/lib/format'
import { formatWatch, latestOfficial } from '@/lib/official'
import type { PostSnapshotPoint } from '@/lib/queries/posts'

const pct = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

/**
 * Métricas oficiais do Instagram (C2), do snapshot oficial mais recente. Reel:
 * tempo assistido e taxa de pulo; feed: seguidores e visitas ao perfil. Sem
 * oficial, nada.
 */
export function OfficialPostMetrics({ snapshots, format }: { snapshots: PostSnapshotPoint[]; format: string }) {
  const titleId = useId()
  const o = latestOfficial(snapshots)
  if (!o) return null
  const reel = format === 'reel'
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-6">
      <div className="flex flex-col gap-0.5">
        <h2 id={titleId} className="text-body-lg font-medium text-text-primary">
          Métricas oficiais
        </h2>
        <p className="text-caption text-text-secondary">
          Instagram oficial · até 48h de atraso · atualizado {formatRelative(o.captured_at)}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <MetricCard label="Alcance" value={o.reach} />
        <MetricCard label="Salvamentos" value={o.saves} />
        <MetricCard label="Compartilhamentos" value={o.shares} />
        <MetricCard label="Reposts" value={o.reposts} />
        {reel ? (
          <>
            <MetricCard label="Tempo médio assistido" value={o.avg_watch_ms} format={formatWatch} />
            <MetricCard label="Taxa de pulo" value={o.skip_rate} format={(v) => `${pct.format(v)}%`} />
          </>
        ) : (
          <>
            <MetricCard label="Seguidores" value={o.follows} />
            <MetricCard label="Visitas ao perfil" value={o.profile_visits} />
          </>
        )}
      </div>
    </section>
  )
}
