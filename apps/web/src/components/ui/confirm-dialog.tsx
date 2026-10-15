'use client'

import type { LucideIcon } from 'lucide-react'
import { AlertDialog } from 'radix-ui'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { Button } from './button'
import { modalDescriptionClass, modalFooterClass, modalPanelClass, modalTitleClass, overlayClass } from './modal'

export type ConfirmDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description: ReactNode
  confirmLabel: string
  /** Ícone lucide do botão de confirmar (ex.: `Trash2`). */
  confirmIcon?: LucideIcon
  /** Confirmar bloqueado (ex.: até digitar o @ que será apagado). */
  confirmDisabled?: boolean
  cancelLabel?: string
  /** Botão de confirmar vermelho (apagar, remover). */
  destructive?: boolean
  /** Confirmação em andamento: o botão fica em loading e o diálogo não fecha sozinho. */
  loading?: boolean
  onConfirm: () => void
  children?: ReactNode
}

/** Confirmação (Radix AlertDialog): Esc, clique fora e "Cancelar" nunca confirmam. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  confirmIcon,
  confirmDisabled = false,
  cancelLabel = 'Cancelar',
  destructive = false,
  loading = false,
  onConfirm,
  children,
}: ConfirmDialogProps) {
  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => !loading && onOpenChange(next)}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={overlayClass} />
        <AlertDialog.Content className={modalPanelClass}>
          <div className={cn('flex flex-col gap-1.5 px-6 pt-5', children ? 'pb-0' : 'pb-6')}>
            <AlertDialog.Title className={modalTitleClass}>{title}</AlertDialog.Title>
            <AlertDialog.Description className={modalDescriptionClass}>{description}</AlertDialog.Description>
          </div>
          {children && <div className="p-6">{children}</div>}
          <div className={modalFooterClass}>
            <AlertDialog.Cancel asChild>
              <Button variant="outline" disabled={loading}>
                {cancelLabel}
              </Button>
            </AlertDialog.Cancel>
            <Button
              variant={destructive ? 'destructive' : 'primary'}
              loading={loading}
              icon={confirmIcon}
              disabled={confirmDisabled}
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
