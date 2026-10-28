'use client'

import { Tooltip as TooltipPrimitive } from 'radix-ui'
import { createContext, useContext, type ReactNode } from 'react'
import { cn } from '@/lib/cn'

export type TooltipProps = {
  content: ReactNode
  /** Precisa ser focável (botão, link ou elemento com `tabIndex={0}`). */
  children: ReactNode
  side?: 'top' | 'right' | 'bottom' | 'left'
  className?: string
}

const DELAY_MS = 200
const HasProvider = createContext(false)

/** Provider único na raiz do app (tabelas com muitas dicas não criam um por célula). */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <TooltipPrimitive.Provider delayDuration={DELAY_MS}>
      <HasProvider value>{children}</HasProvider>
    </TooltipPrimitive.Provider>
  )
}

/** Dica no hover e no foco. Usa o `TooltipProvider` da raiz; solta (sem ele), cria o próprio. */
export function Tooltip(props: TooltipProps) {
  const hasProvider = useContext(HasProvider)
  if (hasProvider) return <TooltipInner {...props} />
  return (
    <TooltipPrimitive.Provider delayDuration={DELAY_MS}>
      <TooltipInner {...props} />
    </TooltipPrimitive.Provider>
  )
}

function TooltipInner({ content, children, side = 'top', className }: TooltipProps) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          className={cn(
            'z-50 max-w-72 origin-(--radix-tooltip-content-transform-origin) rounded-sm bg-primary px-2.5 py-1.5 text-caption font-medium text-primary-foreground shadow-raised',
            'data-[state=delayed-open]:animate-pop-in data-[state=instant-open]:animate-fade-in data-[state=closed]:animate-pop-out',
            className,
          )}
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}
