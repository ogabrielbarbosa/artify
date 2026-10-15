'use client'

import type { LucideIcon } from 'lucide-react'
import { ChevronDown } from 'lucide-react'
import { useId, type ReactNode, type Ref, type SelectHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'
import { Field, fieldBox, fieldControl, fieldDescriptionId } from './field'

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label?: ReactNode
  helper?: ReactNode
  error?: ReactNode
  icon?: LucideIcon
  wrapperClassName?: string
  ref?: Ref<HTMLSelectElement>
}

/** `<select>` nativo com a pele do Input (teclado e leitor de tela de graça). Opções via `<option>`. */
export function Select({ id, label, helper, error, icon: Icon, className, wrapperClassName, children, ...props }: SelectProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  return (
    <Field id={inputId} label={label} helper={helper} error={error} className={wrapperClassName}>
      <div className={cn(fieldBox, 'relative h-10', className)}>
        {Icon && <Icon aria-hidden />}
        <select
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={fieldDescriptionId(inputId, { helper, error })}
          className={cn(fieldControl, 'h-full cursor-pointer appearance-none pr-6 [&>option]:bg-popover')}
          {...props}
        >
          {children}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute right-3" />
      </div>
    </Field>
  )
}
