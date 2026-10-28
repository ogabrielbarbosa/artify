'use client'

import type { LucideIcon } from 'lucide-react'
import { CircleCheck, CircleX, Info, X } from 'lucide-react'
import { Toast as ToastPrimitive } from 'radix-ui'
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/cn'

export type ToastTone = 'success' | 'error' | 'info'
export type ToastInput = { title: string; description?: string; tone?: ToastTone }
type ToastItem = ToastInput & { id: number }

const icons: Record<ToastTone, { Icon: LucideIcon; color: string }> = {
  success: { Icon: CircleCheck, color: 'text-success' },
  error: { Icon: CircleX, color: 'text-error' },
  info: { Icon: Info, color: 'text-info' },
}

const ToastContext = createContext<{ toast: (t: ToastInput) => void } | null>(null)

/** Fila de toasts no canto inferior direito. Monte uma vez perto da raiz. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const nextId = useRef(0)

  const toast = useCallback((t: ToastInput) => {
    nextId.current += 1
    const id = nextId.current
    setItems((prev) => [...prev, { ...t, id }])
  }, [])

  const remove = (id: number) => setItems((prev) => prev.filter((t) => t.id !== id))
  const value = useMemo(() => ({ toast }), [toast])

  return (
    <ToastContext.Provider value={value}>
      <ToastPrimitive.Provider swipeDirection="right" duration={5000} label="Notificação">
        {children}
        {items.map(({ id, title, description, tone = 'success' }) => {
          const { Icon, color } = icons[tone]
          return (
            <ToastPrimitive.Root
              key={id}
              onOpenChange={(open) => !open && remove(id)}
              className={cn(
                'flex w-70 items-start gap-3 rounded-md border border-border bg-popover px-3.5 py-3 shadow-overlay',
                'data-[state=open]:animate-toast-in data-[state=closed]:animate-toast-out',
                // Arrastar para a direita fecha; soltar antes do limite volta ao lugar.
                'data-[swipe=move]:translate-x-(--radix-toast-swipe-move-x)',
                'data-[swipe=cancel]:translate-x-0 data-[swipe=cancel]:transition-[translate] data-[swipe=cancel]:duration-200',
                'data-[swipe=end]:animate-toast-swipe-out',
              )}
            >
              <Icon aria-hidden className={cn('mt-px size-4 shrink-0 animate-check-pop [animation-delay:120ms]', color)} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <ToastPrimitive.Title className="text-sm font-medium text-text-primary">{title}</ToastPrimitive.Title>
                {description && (
                  <ToastPrimitive.Description className="text-caption text-text-secondary">
                    {description}
                  </ToastPrimitive.Description>
                )}
              </div>
              <ToastPrimitive.Close
                aria-label="Fechar"
                className="cursor-pointer rounded-xs text-text-secondary outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
              >
                <X aria-hidden className="size-3.5" />
              </ToastPrimitive.Close>
            </ToastPrimitive.Root>
          )
        })}
        <ToastPrimitive.Viewport className="fixed right-4 bottom-4 z-[60] flex max-w-[calc(100vw-32px)] flex-col gap-2 outline-none" />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  )
}

/** `const { toast } = useToast(); toast({ title: 'Card criado' })` */
export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast precisa de <ToastProvider>')
  return ctx
}
