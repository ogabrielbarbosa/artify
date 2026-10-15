'use client'

import type { LucideIcon } from 'lucide-react'
import { ArrowDownRight, ArrowUpRight, Flame, Info, Minus, TrendingUp } from 'lucide-react'
import { cn } from '@/lib/cn'
import { formatMultiplier } from '@/lib/format'
import { LABELS, type OutlierTier } from '@/lib/labels'
import { focusRing } from './button'
import { Tooltip } from './tooltip'

export const NO_BASELINE_HINT = 'Precisamos de pelo menos 5 posts anteriores desta conta'

const styles: Record<OutlierTier | 'none', { box: string; icon: LucideIcon }> = {
  viral: { box: 'bg-outlier-viral text-outlier-viral-fg', icon: Flame },
  hit: { box: 'bg-outlier-hit/20 text-outlier-viral', icon: TrendingUp },
  above_average: { box: 'bg-brand/8 text-outlier-above-fg', icon: ArrowUpRight },
  average: { box: 'bg-accent-surface text-text-secondary', icon: Minus },
  below_average: { box: 'bg-muted border border-border text-text-tertiary', icon: ArrowDownRight },
  none: { box: 'border border-border-strong text-text-tertiary', icon: Info },
}

const sizes = {
  sm: 'h-5.5 px-2 gap-1 text-caption [&_svg]:size-3',
  md: 'h-6 px-2.25 gap-1.25 text-caption [&_svg]:size-3',
  lg: 'h-11 px-4 gap-2 text-body-lg [&_svg]:size-4.5',
}

export type OutlierBadgeProps = {
  /** `null` (sem base) vira "Sem base" com a dica. */
  tier: OutlierTier | 'none' | null
  score: number | null
  /** sm H22 (tabela) · md H24 · lg H44 (detalhe do post, "… a mediana"). */
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

/** Faixa de desempenho do post contra a mediana da conta: "Viral · 5,2×". */
export function OutlierBadge({ tier, score, size = 'md', className }: OutlierBadgeProps) {
  const key = tier ?? 'none'
  const { box, icon: Icon } = styles[key]
  const classes = cn(
    'inline-flex shrink-0 items-center rounded-pill font-semibold whitespace-nowrap',
    sizes[size],
    box,
    className,
  )
  if (key === 'none') {
    return (
      <Tooltip content={NO_BASELINE_HINT}>
        <span tabIndex={0} className={cn(classes, focusRing)}>
          <Icon aria-hidden />
          {LABELS.outlierTier.none}
        </span>
      </Tooltip>
    )
  }
  const multiplier = score === null ? '' : ` · ${formatMultiplier(score)}${size === 'lg' ? ' a mediana' : ''}`
  return (
    <span className={classes}>
      <Icon aria-hidden />
      {LABELS.outlierTier[key]}
      {multiplier}
    </span>
  )
}
