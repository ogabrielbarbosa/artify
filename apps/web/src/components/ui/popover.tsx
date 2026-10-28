'use client'

import { Popover as PopoverPrimitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/cn'
import { popoverPanelClass } from './dropdown-menu'

export const Popover = PopoverPrimitive.Root
export const PopoverTrigger = PopoverPrimitive.Trigger
export const PopoverClose = PopoverPrimitive.Close

/** Painel flutuante com a pele do Dropdown (f popover, r 12, sombra raised). */
export function PopoverContent({ className, sideOffset = 6, align = 'start', ...props }: ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        sideOffset={sideOffset}
        align={align}
        className={cn(popoverPanelClass, 'origin-(--radix-popover-content-transform-origin) p-3', className)}
        {...props}
      />
    </PopoverPrimitive.Portal>
  )
}
