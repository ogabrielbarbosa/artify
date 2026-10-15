'use client'

import { LayoutGrid, Table2 } from 'lucide-react'
import { ToggleGroup } from 'radix-ui'
import { cn } from '@/lib/cn'

export type ViewMode = 'grid' | 'table'

const items = [
  { value: 'grid', label: 'Grade', icon: LayoutGrid },
  { value: 'table', label: 'Tabela', icon: Table2 },
] as const

/** Alterna grade/tabela. */
export function ViewToggle({
  value,
  onValueChange,
  className,
}: {
  value: ViewMode
  onValueChange: (value: ViewMode) => void
  className?: string
}) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      onValueChange={(v) => v && onValueChange(v as ViewMode)}
      aria-label="Visualização"
      className={cn('inline-flex items-center gap-0.5 rounded-pill border border-border bg-muted p-0.75', className)}
    >
      {items.map(({ value: v, label, icon: Icon }) => (
        <ToggleGroup.Item
          key={v}
          value={v}
          aria-label={label}
          className={cn(
            'grid h-8 w-10 cursor-pointer place-items-center rounded-pill text-text-secondary transition-colors hover:text-text-primary',
            'data-[state=on]:bg-accent-surface data-[state=on]:text-text-primary',
            'outline-none focus-visible:outline-2 focus-visible:outline-ring',
          )}
        >
          <Icon aria-hidden className="size-4" />
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  )
}
