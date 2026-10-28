'use client'

import { Switch as SwitchPrimitive } from 'radix-ui'
import { useId, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/cn'

export type SwitchProps = ComponentProps<typeof SwitchPrimitive.Root> & { label?: ReactNode }

/** Track 36×20, knob 16; ligado f primary. Texto ao lado (ex.: "Ativo"/"Pausado"). */
export function Switch({ id, label, className, ...props }: SwitchProps) {
  const autoId = useId()
  const switchId = id ?? autoId
  const control = (
    <SwitchPrimitive.Root
      id={switchId}
      className={cn(
        'peer relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-[10px] border transition-colors duration-200',
        'data-[state=checked]:border-primary data-[state=checked]:bg-primary',
        'data-[state=unchecked]:border-border-strong data-[state=unchecked]:bg-accent-surface',
        'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          'block size-4 rounded-full shadow-sm transition-[translate,background-color] duration-300 ease-spring',
          'data-[state=checked]:translate-x-[17px] data-[state=checked]:bg-primary-foreground',
          'data-[state=unchecked]:translate-x-px data-[state=unchecked]:bg-text-secondary',
        )}
      />
    </SwitchPrimitive.Root>
  )
  if (!label) return control
  return (
    <div className="inline-flex items-center gap-2.5">
      {control}
      <label htmlFor={switchId} className="cursor-pointer text-body text-text-primary peer-disabled:opacity-50">
        {label}
      </label>
    </div>
  )
}
