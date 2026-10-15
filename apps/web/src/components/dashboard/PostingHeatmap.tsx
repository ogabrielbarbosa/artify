'use client'

import { AlarmClock } from 'lucide-react'
import { Skeleton } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatMultiplier } from '@/lib/format'
import type { HeatmapCell } from '@/lib/queries/dashboard'
import { Panel } from './Panel'

/** Linhas Seg…Dom (o `dow` do Postgres começa no domingo). */
const ROWS = [
  { dow: 1, label: 'Seg' },
  { dow: 2, label: 'Ter' },
  { dow: 3, label: 'Qua' },
  { dow: 4, label: 'Qui' },
  { dow: 5, label: 'Sex' },
  { dow: 6, label: 'Sáb' },
  { dow: 0, label: 'Dom' },
] as const
const BUCKETS = [0, 1, 2, 3, 4, 5, 6, 7] as const
const MIN_POSTS = 2

type Level = 'empty' | 1 | 2 | 3 | 4 | 5
/** Cor pela mediana do outlier, na escala da marca (mesma do selo de outlier). */
const LEVEL_CLASS: Record<Level, string> = {
  empty: 'bg-muted border border-border',
  1: 'bg-brand/10',
  2: 'bg-brand/20',
  3: 'bg-brand/40',
  4: 'bg-brand/70',
  5: 'bg-brand',
}
const LEGEND: Level[] = [1, 2, 3, 4, 5]

export function heatLevel(cell: HeatmapCell | undefined): Level {
  if (!cell || cell.posts < MIN_POSTS || cell.median_score === null) return 'empty'
  const s = cell.median_score
  if (s < 0.75) return 1
  if (s < 1) return 2
  if (s < 1.5) return 3
  if (s < 2) return 4
  return 5
}

const hours = (bucket: number) => `${bucket * 3}h–${bucket * 3 + 3}h`
const dayName = (dow: number) => ROWS.find((r) => r.dow === dow)!.label

function cellLabel(dow: number, bucket: number, cell: HeatmapCell | undefined): string {
  const where = `${dayName(dow)}, ${hours(bucket)}`
  if (!cell) return `${where}: sem posts`
  if (cell.posts < MIN_POSTS) return `${where}: Menos de 2 posts`
  if (cell.median_score === null) return `${where}: sem outlier · ${cell.posts} posts`
  return `${where}: mediana ${formatMultiplier(cell.median_score)} · ${cell.posts} posts`
}

/** "ter e qui, 18h–21h" / "ter 18h–21h e qui 9h–12h" a partir das 2 melhores células. */
function bestTimes(cells: HeatmapCell[]): { text: string; count: number } | null {
  const best = cells
    .filter((c) => heatLevel(c) !== 'empty')
    .sort((a, b) => b.median_score! - a.median_score!)
    .slice(0, 2)
  const [a, b] = best
  if (!a) return null
  const day = (c: HeatmapCell) => dayName(c.dow).toLowerCase()
  if (!b) return { text: `${day(a)}, ${hours(a.bucket)}`, count: 1 }
  if (a.bucket === b.bucket) {
    const [x, y] = [a, b].sort((m, n) => ((m.dow + 6) % 7) - ((n.dow + 6) % 7))
    return { text: `${day(x!)} e ${day(y!)}, ${hours(a.bucket)}`, count: 2 }
  }
  return { text: `${day(a)} ${hours(a.bucket)} e ${day(b)} ${hours(b.bucket)}`, count: 2 }
}

/** Melhor horário para postar: dia da semana × faixa de 3 h, pela mediana do outlier (mapa §3). */
export function PostingHeatmap({
  cells,
  loading,
  handle,
  own,
  className,
}: {
  cells: HeatmapCell[] | undefined
  loading: boolean
  handle: string
  own: boolean
  className?: string
}) {
  const list = cells ?? []
  const byKey = new Map(list.map((c) => [`${c.dow}:${c.bucket}`, c]))
  const best = bestTimes(list)
  const description = loading
    ? undefined
    : best
      ? `Mediana do outlier por dia × faixa de 3 h · ${own ? 'só minha conta' : `só @${handle}`}`
      : 'Precisamos de mais posts analisados para calcular'

  return (
    <Panel title="Melhor horário para postar" description={description} className={className}>
      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="flex flex-col gap-4">
          <div role="group" aria-label="Mapa de calor" className="grid grid-cols-[32px_repeat(8,minmax(0,1fr))] gap-1">
            <span />
            {BUCKETS.map((b) => (
              <span key={b} className="text-center font-mono text-micro text-text-tertiary">
                {b * 3}h
              </span>
            ))}
            {ROWS.map((row) => (
              <div key={row.dow} className="contents">
                <span className="self-center text-caption text-text-secondary">{row.label}</span>
                {BUCKETS.map((b) => {
                  const cell = byKey.get(`${row.dow}:${b}`)
                  const level = heatLevel(cell)
                  const label = cellLabel(row.dow, b, cell)
                  return (
                    <div
                      key={b}
                      role="img"
                      aria-label={label}
                      title={label}
                      data-level={level}
                      className={cn('h-6 rounded-[4px] md:h-7', LEVEL_CLASS[level])}
                    />
                  )
                })}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-text-tertiary">
            <span className="inline-flex items-center gap-1.5">
              Menor
              {LEGEND.map((l) => (
                <span key={l} aria-hidden className={cn('h-2.5 w-3.5 rounded-[2px]', LEVEL_CLASS[l])} />
              ))}
              Maior outlier
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className={cn('h-2.5 w-3.5 rounded-[2px]', LEVEL_CLASS.empty)} />
              Menos de 2 posts
            </span>
          </div>
          {best && (
            <p className="flex items-center gap-2 rounded-sm bg-muted px-3 py-2.5 text-caption text-text-primary">
              <AlarmClock aria-hidden className="size-3.5 shrink-0 text-brand" />
              {own
                ? best.count > 1
                  ? 'Seus melhores horários: '
                  : 'Seu melhor horário: '
                : `Melhores horários de @${handle}: `}
              {best.text}
            </p>
          )}
        </div>
      )}
    </Panel>
  )
}
