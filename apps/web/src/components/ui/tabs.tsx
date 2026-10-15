'use client'

import { Tabs as TabsPrimitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/cn'

/** Abas sobre Radix (setas do teclado navegam entre elas). */
export const Tabs = TabsPrimitive.Root

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List className={cn(
        // Borda inferior como sombra: rola na horizontal no celular sem cortar a linha da aba ativa.
        'flex max-w-full items-end gap-6 overflow-x-auto shadow-[inset_0_-1px_0_var(--color-border)] [scrollbar-width:none]',
        className,
      )} {...props} />
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'shrink-0 cursor-pointer border-b-2 border-transparent px-0.5 py-2.5 text-body text-text-secondary transition-colors',
        'hover:text-text-primary data-[state=active]:border-text-primary data-[state=active]:font-medium data-[state=active]:text-text-primary',
        'rounded-t-xs outline-none focus-visible:outline-2 focus-visible:outline-ring',
        className,
      )}
      {...props}
    />
  )
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn('outline-none', className)} {...props} />
}
