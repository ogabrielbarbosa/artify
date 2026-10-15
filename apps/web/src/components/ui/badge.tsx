import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/cn'

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'error' | 'info' | 'brand'

const tones: Record<BadgeTone, { box: string; dot: string }> = {
  neutral: { box: 'bg-accent-surface text-text-secondary-fg', dot: 'bg-text-secondary' },
  success: { box: 'bg-success-muted text-success', dot: 'bg-success' },
  warning: { box: 'bg-warning-muted text-warning', dot: 'bg-warning' },
  error: { box: 'bg-error-muted text-error', dot: 'bg-error' },
  info: { box: 'bg-info-muted text-info', dot: 'bg-info' },
  brand: { box: 'bg-brand text-brand-foreground', dot: '' },
}

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
  tone?: BadgeTone
  /** md H24 · sm H20 (dentro de cards). */
  size?: 'md' | 'sm'
  /** Dot à esquerda; padrão: todos os tons menos `brand`. */
  dot?: boolean
}

/** Status em pill (Ativo, Pendente, Falhou…). */
export function Badge({ tone = 'neutral', size = 'md', dot, className, children, ...props }: BadgeProps) {
  const showDot = dot ?? tone !== 'brand'
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-pill px-2.5 font-medium whitespace-nowrap',
        size === 'md' ? 'h-6 text-caption' : 'h-5 text-micro',
        tones[tone].box,
        className,
      )}
      {...props}
    >
      {showDot && <span aria-hidden className={cn('size-1.5 rounded-full', tones[tone].dot)} />}
      {children}
    </span>
  )
}

/** Etiqueta neutra com borda (ex.: "Contradição", "Fixado"). */
export function Tag({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn(
        'inline-flex h-6 shrink-0 items-center rounded-xs border border-border-strong px-2 text-caption text-text-secondary whitespace-nowrap',
        className,
      )}
      {...props}
    />
  )
}
