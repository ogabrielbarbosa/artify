import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

/** Caixa do campo (H40, f input, r 12); foco: borda ring + glow; erro: borda error. */
export const fieldBox = cn(
  // Abaixo de 768 px, 16 px: com menos o Safari do iPhone dá zoom no foco.
  'flex w-full items-center gap-2 rounded-md border border-input-border bg-input px-3 text-body text-text-primary max-md:text-body-lg',
  'transition-[border-color,box-shadow]',
  'focus-within:border-ring focus-within:shadow-focus',
  'has-[[aria-invalid=true]]:border-error has-[[aria-invalid=true]]:focus-within:shadow-none',
  'has-disabled:opacity-50 has-disabled:border-border',
  '[&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-text-secondary',
)

export const fieldControl =
  'min-w-0 flex-1 bg-transparent outline-none placeholder:text-text-tertiary disabled:cursor-not-allowed'

export type FieldProps = {
  id: string
  label?: ReactNode
  helper?: ReactNode
  /** Mensagem de erro; substitui o helper e marca o campo. */
  error?: ReactNode
  className?: string
  children: ReactNode
}

export function fieldDescriptionId(id: string, p: { helper?: ReactNode; error?: ReactNode }) {
  return p.error || p.helper ? `${id}-description` : undefined
}

/** Label → campo → helper/erro, em coluna (gap 8). */
export function Field({ id, label, helper, error, className, children }: FieldProps) {
  const description = error ?? helper
  return (
    <div className={cn('flex w-full flex-col gap-2', className)}>
      {label && (
        <label htmlFor={id} className="text-body font-medium text-text-primary">
          {label}
        </label>
      )}
      {children}
      {description && (
        <p id={`${id}-description`} className={cn('text-caption', error ? 'text-error' : 'text-text-tertiary')}>
          {description}
        </p>
      )}
    </div>
  )
}
