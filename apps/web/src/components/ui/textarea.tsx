'use client'

import { useId, type ReactNode, type Ref, type TextareaHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'
import { Field, fieldBox, fieldControl, fieldDescriptionId } from './field'

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label?: ReactNode
  helper?: ReactNode
  error?: ReactNode
  wrapperClassName?: string
  ref?: Ref<HTMLTextAreaElement>
}

export function Textarea({ id, label, helper, error, className, wrapperClassName, ...props }: TextareaProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  return (
    <Field id={inputId} label={label} helper={helper} error={error} className={wrapperClassName}>
      <div className={cn(fieldBox, 'items-stretch p-3')}>
        <textarea
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={fieldDescriptionId(inputId, { helper, error })}
          className={cn(fieldControl, 'min-h-18 resize-y', className)}
          {...props}
        />
      </div>
    </Field>
  )
}
