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
        'relative shrink-0 cursor-pointer px-0.5 py-2.5 text-body text-text-secondary transition-colors duration-200',
        'hover:text-text-primary data-[state=active]:font-medium data-[state=active]:text-text-primary',
        // Sublinhado da aba ativa: cresce do centro (scale-x) em vez de aparecer de uma vez.
        'after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:origin-center after:scale-x-0 after:rounded-full after:bg-text-primary',
        'after:transition-transform after:duration-300 after:ease-out-expo data-[state=active]:after:scale-x-100',
        'rounded-t-xs outline-none focus-visible:outline-2 focus-visible:outline-ring',
        className,
      )}
      {...props}
    />
  )
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn('outline-none data-[state=active]:animate-page-in', className)} {...props} />
}
