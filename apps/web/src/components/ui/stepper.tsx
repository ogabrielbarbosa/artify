import { Check } from 'lucide-react'
import { Fragment } from 'react'
import { cn } from '@/lib/cn'

export type StepperProps = {
  steps: string[]
  /** Passo atual, começando em 1. */
  current: number
  className?: string
}

/** Passos do onboarding: concluído (lime + check) → atual (primary) → futuro (contorno). */
export function Stepper({ steps, current, className }: StepperProps) {
  return (
    <ol className={cn('flex items-center gap-3.5', className)} aria-label={`Passo ${current} de ${steps.length}`}>
      {steps.map((label, i) => {
        const n = i + 1
        const state = n < current ? 'done' : n === current ? 'current' : 'todo'
        return (
          <Fragment key={label}>
            {i > 0 && (
              <li aria-hidden className={cn('h-px w-9 max-sm:w-5', n <= current ? 'bg-outlier-hit' : 'bg-border-strong')} />
            )}
            <li className="flex items-center gap-2" aria-current={state === 'current' ? 'step' : undefined}>
              <span
                className={cn(
                  'grid size-5.5 place-items-center rounded-full font-mono text-micro font-semibold',
                  state === 'done' && 'bg-outlier-viral text-outlier-viral-fg',
                  state === 'current' && 'bg-primary text-primary-foreground',
                  state === 'todo' && 'border border-border-strong text-text-secondary',
                )}
              >
                {state === 'done' ? <Check aria-hidden className="size-3" strokeWidth={3} /> : n}
              </span>
              <span
                className={cn(
                  'text-sm',
                  // No celular só o rótulo do passo atual aparece (cabe em 375px).
                  state !== 'current' && 'max-sm:sr-only',
                  state === 'done' && 'text-text-secondary-fg',
                  state === 'current' && 'font-medium text-text-primary',
                  state === 'todo' && 'text-text-secondary',
                )}
              >
                {label}
              </span>
            </li>
          </Fragment>
        )
      })}
    </ol>
  )
}
