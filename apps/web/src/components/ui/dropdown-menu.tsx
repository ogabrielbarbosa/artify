'use client'

import type { LucideIcon } from 'lucide-react'
import { Check } from 'lucide-react'
import { DropdownMenu as Menu } from 'radix-ui'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/cn'

export const DropdownMenu = Menu.Root
export const DropdownMenuTrigger = Menu.Trigger
export const DropdownMenuRadioGroup = Menu.RadioGroup

/** Painel flutuante; abre crescendo a partir do gatilho (o Radix diz a origem em `--radix-*-transform-origin`). */
export const popoverPanelClass = cn(
  'z-50 rounded-md border border-border bg-popover shadow-raised outline-none',
  'data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out',
)

export function DropdownMenuContent({ className, sideOffset = 6, align = 'end', ...props }: ComponentProps<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content
        sideOffset={sideOffset}
        align={align}
        className={cn(popoverPanelClass, 'flex w-60 origin-(--radix-dropdown-menu-content-transform-origin) flex-col gap-0.5 p-1.5', className)}
        {...props}
      />
    </Menu.Portal>
  )
}

const itemClass = cn(
  'flex h-8.5 coarse:h-11 cursor-pointer items-center gap-2.5 rounded-sm px-2.5 text-body text-text-primary outline-none select-none transition-colors duration-100',
  'data-[highlighted]:bg-accent-surface data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
  '[&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-text-secondary [&>svg]:transition-colors data-[highlighted]:[&>svg]:text-text-primary',
)

export type DropdownMenuItemProps = ComponentProps<typeof Menu.Item> & {
  icon?: LucideIcon
  shortcut?: string
  destructive?: boolean
}

export function DropdownMenuItem({ icon: Icon, shortcut, destructive, className, children, ...props }: DropdownMenuItemProps) {
  return (
    <Menu.Item className={cn(itemClass, destructive && 'text-error [&>svg]:text-error', className)} {...props}>
      {Icon && <Icon aria-hidden />}
      <span className="flex-1 truncate">{children}</span>
      {shortcut && <span className="text-caption text-text-tertiary">{shortcut}</span>}
    </Menu.Item>
  )
}

/** Opção de um grupo exclusivo (ex.: "Ordenar por"); a atual ganha "✓". */
export function DropdownMenuRadioItem({ className, children, ...props }: ComponentProps<typeof Menu.RadioItem>) {
  return (
    <Menu.RadioItem className={cn(itemClass, className)} {...props}>
      <span className="flex-1 truncate">{children}</span>
      <Menu.ItemIndicator>
        <Check aria-hidden className="size-3.5 text-text-primary" />
      </Menu.ItemIndicator>
    </Menu.RadioItem>
  )
}

/** Opção marcável de um filtro com várias escolhas (Formato, Outlier…); fica aberto ao marcar. */
export function DropdownMenuCheckboxItem({ className, children, onSelect, ...props }: ComponentProps<typeof Menu.CheckboxItem>) {
  return (
    <Menu.CheckboxItem
      className={cn(itemClass, className)}
      onSelect={(e) => {
        e.preventDefault()
        onSelect?.(e)
      }}
      {...props}
    >
      <span className="flex-1 truncate">{children}</span>
      <Menu.ItemIndicator>
        <Check aria-hidden className="size-3.5 text-text-primary" />
      </Menu.ItemIndicator>
    </Menu.CheckboxItem>
  )
}

export function DropdownMenuLabel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <Menu.Label className={cn('px-2.5 pt-1.5 pb-1 text-micro font-medium text-text-tertiary uppercase', className)}>
      {children}
    </Menu.Label>
  )
}

export function DropdownMenuSeparator({ className }: { className?: string }) {
  return <Menu.Separator className={cn('mx-0 my-1 h-px bg-border', className)} />
}
