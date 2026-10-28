'use client'

import { X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { modalTitleClass, overlayClass } from './modal'

export type DrawerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  children?: ReactNode
  className?: string
  /** Ao fechar: para onde o foco volta (sem `Dialog.Trigger`, o Radix não sabe). */
  onCloseAutoFocus?: (event: Event) => void
}

/** Painel lateral direito (Radix Dialog): foco preso, Esc ou clique fora fecha, foco volta ao gatilho. */
export function Drawer({ open, onOpenChange, title, children, className, onCloseAutoFocus }: DrawerProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClass} />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={onCloseAutoFocus}
          className={cn(
            'fixed inset-y-0 right-0 z-50 flex w-full max-w-120 flex-col border-l border-border bg-popover shadow-overlay outline-none',
            'data-[state=open]:animate-drawer-in data-[state=closed]:animate-drawer-out',
            className,
          )}
        >
          <div className="flex items-center gap-4 border-b border-border px-6 py-4">
            <Dialog.Title className={cn(modalTitleClass, 'min-w-0 flex-1 truncate')}>{title}</Dialog.Title>
            <Dialog.Close
              aria-label="Fechar"
              className="-m-2 grid size-8 shrink-0 cursor-pointer place-items-center rounded-xs text-text-secondary outline-none transition-[color,rotate] duration-200 hover:rotate-90 hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring coarse:size-10"
            >
              <X aria-hidden className="size-4" />
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-6">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
