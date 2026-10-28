'use client'

import { X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export const overlayClass = cn(
  'fixed inset-0 z-50 bg-bg-deep/70 backdrop-blur-[2px]',
  'data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out',
)
export const modalPanelClass = cn(
  'fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-32px)] w-[calc(100vw-32px)] max-w-110 -translate-x-1/2 -translate-y-1/2 flex-col',
  'overflow-hidden rounded-lg border border-border bg-popover shadow-overlay outline-none',
  'data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out',
)
export const modalTitleClass = 'font-display text-h3 font-medium text-text-primary'
export const modalDescriptionClass = 'text-body leading-normal text-text-secondary'
// Quebra linha quando os botões não cabem (celular).
export const modalFooterClass = 'flex flex-wrap items-center justify-end gap-2 border-t border-border bg-surface px-6 py-4'

export type ModalProps = {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Elemento que abre o modal (opcional se controlado). */
  trigger?: ReactNode
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  /** Ações do rodapé (Outline "Cancelar" + primária). Use `ModalClose` para fechar. */
  footer?: ReactNode
  className?: string
}

/** Diálogo modal (Radix): foco preso, Esc fecha, foco volta ao gatilho. */
export function Modal({ open, onOpenChange, trigger, title, description, children, footer, className }: ModalProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClass} />
        <Dialog.Content className={cn(modalPanelClass, className)} {...(description ? {} : { 'aria-describedby': undefined })}>
          <div className="flex items-start gap-4 px-6 pt-5">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Dialog.Title className={modalTitleClass}>{title}</Dialog.Title>
              {description && <Dialog.Description className={modalDescriptionClass}>{description}</Dialog.Description>}
            </div>
            <Dialog.Close
              aria-label="Fechar"
              className="-m-2 grid size-8 shrink-0 cursor-pointer place-items-center rounded-xs text-text-secondary outline-none transition-[color,rotate] duration-200 hover:rotate-90 hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring coarse:size-10"
            >
              <X aria-hidden className="size-4" />
            </Dialog.Close>
          </div>
          <div className="min-h-0 overflow-y-auto p-6">{children}</div>
          {footer && <div className={modalFooterClass}>{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** Fecha o Modal ao clicar no filho (`asChild`). */
export const ModalClose = Dialog.Close
