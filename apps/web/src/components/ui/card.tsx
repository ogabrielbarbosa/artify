import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/cn'

/** Painel f card, r 20, borda; compõe com CardHeader/CardContent/CardFooter. */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('overflow-hidden rounded-lg border border-border bg-surface', className)} {...props} />
}

export function CardHeader({
  title,
  description,
  action,
  className,
}: {
  title: ReactNode
  description?: ReactNode
  /** Slot à direita (ex.: botão "Copiar"). */
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex items-start justify-between gap-4 border-b border-border px-6 py-5', className)}>
      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="text-body-lg font-medium text-text-primary">{title}</h3>
        {description && <p className="text-sm text-text-secondary">{description}</p>}
      </div>
      {action}
    </div>
  )
}

export function CardContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-4 p-6', className)} {...props} />
}

/** Ações à direita, borda superior (ex.: Ghost "Cancelar" + Primary "Salvar"). */
export function CardFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('flex items-center justify-end gap-2 border-t border-border px-6 py-4', className)} {...props} />
  )
}
