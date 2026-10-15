'use client'

import { cn } from '@/lib/cn'
import { formatCompact, nullMetricHint, type Metric as MetricKind } from '@/lib/format'
import { focusRing } from './button'
import { Tooltip } from './tooltip'

export type MetricProps = {
  value: number | null
  metric: MetricKind
  /** Dica do "—" quando a métrica nula precisa de outro texto. */
  nullHint?: string
  className?: string
}

/** Número compacto; nulo vira "—" com a dica (nunca 0). */
export function Metric({ value, metric, nullHint, className }: MetricProps) {
  if (value === null) {
    return (
      <Tooltip content={nullHint ?? nullMetricHint(metric)}>
        <span tabIndex={0} className={cn('cursor-help rounded-xs', focusRing, className)}>
          —
        </span>
      </Tooltip>
    )
  }
  return <span className={className}>{formatCompact(value)}</span>
}
