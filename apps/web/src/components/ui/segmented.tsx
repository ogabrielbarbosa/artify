'use client'

import type { LucideIcon } from 'lucide-react'
import { ToggleGroup } from 'radix-ui'
import { cn } from '@/lib/cn'

export type SegmentedOption<T extends string> = { value: T; label: string; icon?: LucideIcon }

export type SegmentedProps<T extends string> = {
  options: SegmentedOption<T>[]
  value: T
  onValueChange: (value: T) => void
  /** Nome acessível do grupo (ex.: "Período"). */
  label: string
  className?: string
}

/** Pill com segmentos (ex.: "7 dias · 30 dias · 90 dias · Personalizado"). Sempre um ativo. */
export function Segmented<T extends string>({ options, value, onValueChange, label, className }: SegmentedProps<T>) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      onValueChange={(v) => v && onValueChange(v as T)}
      aria-label={label}
      className={cn(
        'inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-pill border border-border bg-muted p-0.75 [scrollbar-width:none]',
        className,
      )}
    >
      {options.map(({ value: v, label: text, icon: Icon }) => (
        <ToggleGroup.Item
          key={v}
          value={v}
          className={cn(
            'inline-flex cursor-pointer items-center gap-1.5 rounded-pill py-1.5 text-sm font-medium whitespace-nowrap press duration-200',
            Icon ? 'px-3' : 'px-3.5',
            'text-text-secondary hover:text-text-primary',
            'data-[state=on]:bg-accent-surface data-[state=on]:text-text-primary',
            'outline-none focus-visible:outline-2 focus-visible:outline-ring',
          )}
        >
          {Icon && <Icon aria-hidden className="size-3.25" />}
          {text}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  )
}
