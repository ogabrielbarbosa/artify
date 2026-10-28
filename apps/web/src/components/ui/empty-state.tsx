import type { LucideIcon } from 'lucide-react'
import { Inbox } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export type EmptyStateProps = {
  title: ReactNode
  description?: ReactNode
  /** Botões (Secondary + Primary). */
  action?: ReactNode
  icon?: LucideIcon
  className?: string
}

/** Estado vazio: caixa com ícone, título display 20, descrição e ações, sobre radial da marca a 8%. */
export function EmptyState({ title, description, action, icon: Icon = Inbox, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'stagger flex w-full flex-col items-center gap-4 rounded-lg border border-border-strong px-8 py-12 text-center',
        'bg-[radial-gradient(ellipse_at_top,color-mix(in_srgb,var(--color-brand)_8%,transparent),transparent_70%)]',
        className,
      )}
    >
      <span className="grid size-12 place-items-center rounded-md border border-border bg-surface">
        <Icon aria-hidden className="size-5 text-text-primary" />
      </span>
      <h3 className="font-display text-h3 font-medium text-text-primary">{title}</h3>
      {description && <p className="max-w-md text-body leading-normal text-text-secondary">{description}</p>}
      {action && <div className="flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  )
}
