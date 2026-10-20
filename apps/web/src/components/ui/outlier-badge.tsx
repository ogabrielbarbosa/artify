'use client'

import type { LucideIcon } from 'lucide-react'
import { ArrowDownRight, ArrowUpRight, Flame, Info, Minus, TrendingUp } from 'lucide-react'
import { cn } from '@/lib/cn'
import { formatMultiplier } from '@/lib/format'
import { LABELS, type OutlierTier, type ScoreMetricName } from '@/lib/labels'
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
  /** O que o score mede (`post_with_score.score_metric`); com ele o selo ganha a dica "por views" / "por engajamento". */
  metric?: ScoreMetricName
  /** Só ícone + "3,8×" (card da Biblioteca); o nome da faixa vai para a dica no hover/foco. */
  compact?: boolean
  className?: string
}

const METRIC_HINT: Record<ScoreMetricName, string> = { views: 'por views', engagement: 'por engajamento' }

/** Faixa de desempenho do post contra a mediana da conta: "Viral · 5,2×". */
export function OutlierBadge({
  tier,
  score,
  size = 'md',
  metric,
  compact = false,
  className,
}: OutlierBadgeProps) {
  const key = tier ?? 'none'
  const { box, icon: Icon } = styles[key]
  const classes = cn(
    'inline-flex shrink-0 items-center rounded-pill font-semibold whitespace-nowrap',
    sizes[size],
    box,
    className,
  )
  if (compact) {
    const label = LABELS.outlierTier[key]
    const hint = key === 'none' ? NO_BASELINE_HINT : metric ? METRIC_HINT[metric] : null
    return (
      <Tooltip content={hint ? `${label} · ${hint}` : label}>
        <span
          tabIndex={0}
          aria-label={score === null || key === 'none' ? label : `${label} · ${formatMultiplier(score)}`}
          className={cn(classes, focusRing)}
        >
          <Icon aria-hidden />
          {key !== 'none' && (score === null ? label : formatMultiplier(score))}
        </span>
      </Tooltip>
    )
  }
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
  const badge = (
    <span tabIndex={metric ? 0 : undefined} className={metric ? cn(classes, focusRing) : classes}>
      <Icon aria-hidden />
      {LABELS.outlierTier[key]}
      {multiplier}
    </span>
  )
  return metric ? <Tooltip content={METRIC_HINT[metric]}>{badge}</Tooltip> : badge
}
