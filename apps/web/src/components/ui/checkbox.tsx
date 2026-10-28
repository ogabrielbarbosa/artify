'use client'

import { Check, Minus } from 'lucide-react'
import { Checkbox as CheckboxPrimitive } from 'radix-ui'
import { useId, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/cn'

export type CheckboxProps = ComponentProps<typeof CheckboxPrimitive.Root> & { label?: ReactNode }

/** Caixa 18 r 5; `checked="indeterminate"` mostra `<minus>` (seleção em massa). */
export function Checkbox({ id, label, className, ...props }: CheckboxProps) {
  const autoId = useId()
  const boxId = id ?? autoId
  const box = (
    <CheckboxPrimitive.Root
      id={boxId}
      className={cn(
        'peer grid size-4.5 shrink-0 cursor-pointer place-items-center rounded-[5px] border border-input-border bg-input press',
        'data-[state=checked]:border-primary data-[state=checked]:bg-primary',
        'data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary',
        'text-primary-foreground outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="group animate-check-pop">
        <Check aria-hidden className="size-3 group-data-[state=indeterminate]:hidden" strokeWidth={3} />
        <Minus aria-hidden className="hidden size-3 group-data-[state=indeterminate]:block" strokeWidth={3} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
  if (!label) return box
  return (
    <div className="inline-flex items-center gap-2.5">
      {box}
      <label htmlFor={boxId} className="cursor-pointer text-body text-text-primary peer-disabled:opacity-50">
        {label}
      </label>
    </div>
  )
}
