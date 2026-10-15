import { cn } from '@/lib/cn'

export type ProgressProps = {
  value: number
  /** `null` = indeterminado (sem `aria-valuenow`). */
  max: number | null
  /** Nome acessível; mostrado à esquerda quando `showLabel`. */
  label: string
  showLabel?: boolean
  /** Texto à direita (ex.: "32 de 50", "64%"). */
  valueText?: string
  /** default: trilha H6 com gradiente · job: H4 lime (coletas). */
  variant?: 'default' | 'job'
  /** Cor da barra `job`: em andamento (lime), concluído (verde) ou falhou (vermelho). */
  tone?: 'active' | 'success' | 'error'
  className?: string
}

const jobTones = { active: 'bg-brand-lime', success: 'bg-success', error: 'bg-error' } as const

export function Progress({
  value,
  max,
  label,
  showLabel = false,
  valueText,
  variant = 'default',
  tone = 'active',
  className,
}: ProgressProps) {
  const indeterminate = max === null || max <= 0
  const pct = indeterminate ? 0 : Math.min(100, Math.max(0, (value / max) * 100))
  return (
    <div className={cn('flex w-full flex-col gap-2', className)}>
      {(showLabel || valueText) && (
        <div className="flex items-center justify-between text-sm">
          {showLabel && <span className="text-text-secondary">{label}</span>}
          {valueText && <span className="ml-auto font-medium text-text-primary">{valueText}</span>}
        </div>
      )}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={indeterminate ? undefined : 0}
        aria-valuemax={indeterminate ? undefined : max}
        aria-valuenow={indeterminate ? undefined : value}
        className={cn(
          'relative w-full overflow-hidden bg-accent-surface',
          variant === 'default' ? 'h-1.5 rounded-[3px]' : 'h-1 rounded-[2px]',
        )}
      >
        <div
          className={cn(
            'h-full rounded-[inherit]',
            variant === 'default' ? 'bg-linear-to-r from-brand-blue to-brand-lime' : jobTones[tone],
            indeterminate ? 'absolute w-1/3 animate-progress-indeterminate' : 'transition-[width]',
          )}
          style={indeterminate ? undefined : { width: `${pct}%` }}
        />
      </div>
    </div>
  )
}
