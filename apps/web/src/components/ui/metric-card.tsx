'use client'

import type { LucideIcon } from 'lucide-react'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { formatCompact } from '@/lib/format'
import { focusRing } from './button'
import { Tooltip } from './tooltip'

const percent = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** 3.2 → '+3,2%'; -4.3 → '−4,3%'. */
export function formatDelta(delta: number): string {
  const text = `${percent.format(Math.abs(delta))}%`
  return delta < 0 ? `−${text}` : `+${text}`
}

export type MetricCardProps = {
  label: string
  value: number | null
  /** Variação em pontos percentuais (3.2 = +3,2%); nulo/ausente esconde o selo. */
  delta?: number | null
  /** Legenda ao lado da variação (ex.: "vs. 30 dias anteriores"). */
  hint?: ReactNode
  /** Dica do "—" quando `value` é nulo. */
  nullHint?: string
  icon?: LucideIcon
  /** Formatação do valor; padrão `formatCompact` ("12,4 mil"). */
  format?: (value: number) => string
  className?: string
}

/** KPI do Dashboard: rótulo, valor (display 32) e variação. Nulo é "—", nunca 0. */
export function MetricCard({ label, value, delta, hint, nullHint = 'Não disponível', icon: Icon, format = formatCompact, className }: MetricCardProps) {
  const hasDelta = delta !== null && delta !== undefined
  const down = hasDelta && delta < 0
  return (
    <div className={cn('flex w-full flex-col gap-3.5 rounded-lg border border-border bg-surface p-5', className)}>
      <div className="flex items-center justify-between text-sm text-text-secondary">
        <span>{label}</span>
        {Icon && <Icon aria-hidden className="size-3.5" />}
      </div>
      <div className="font-display text-kpi font-medium leading-[1.1] text-text-primary">
        {value === null ? (
          <Tooltip content={nullHint}>
            <span tabIndex={0} className={cn('cursor-help rounded-xs', focusRing)}>
              —
            </span>
          </Tooltip>
        ) : (
          format(value)
        )}
      </div>
      {(hasDelta || hint) && (
        <div className="flex items-center gap-2">
          {hasDelta && (
            <span
              className={cn(
                'inline-flex items-center gap-0.5 rounded-pill px-1.5 py-0.5 text-caption font-medium',
                down ? 'bg-error-muted text-error' : 'bg-success-muted text-success',
              )}
            >
              {down ? <ArrowDownRight aria-hidden className="size-3" /> : <ArrowUpRight aria-hidden className="size-3" />}
              {formatDelta(delta)}
            </span>
          )}
          {hint && <span className="text-caption text-text-tertiary">{hint}</span>}
        </div>
      )}
    </div>
  )
}
