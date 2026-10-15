import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'

/** Tabela em container card r 20 com borda; rola na horizontal dentro do próprio container. */
export function Table({ className, ...props }: HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="w-full overflow-x-auto rounded-lg border border-border bg-surface">
      <table className={cn('w-full border-collapse text-left', className)} {...props} />
    </div>
  )
}

export function THead({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn('bg-muted', className)} {...props} />
}

export function TBody({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn('[&>tr:last-child]:border-b-0', className)} {...props} />
}

export function TRow({ selected, className, ...props }: HTMLAttributes<HTMLTableRowElement> & { selected?: boolean }) {
  return (
    <tr
      aria-selected={selected || undefined}
      className={cn('border-b border-border', selected && 'bg-brand-lime/4', className)}
      {...props}
    />
  )
}

/** Célula de cabeçalho (H40, 12/500 muted). */
export function TH({ numeric, className, ...props }: ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <th
      scope="col"
      className={cn(
        'h-10 px-4 text-caption font-medium whitespace-nowrap text-text-secondary',
        numeric && 'text-right',
        className,
      )}
      {...props}
    />
  )
}

/** Célula (H52, 14/400); `numeric` = mono 12 à direita. */
export function TCell({ numeric, className, ...props }: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <td
      className={cn(
        'h-13 px-4 text-body text-text-primary',
        numeric && 'text-right font-mono text-caption tabular-nums',
        className,
      )}
      {...props}
    />
  )
}
