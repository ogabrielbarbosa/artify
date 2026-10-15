'use client'

import type { LucideIcon } from 'lucide-react'
import { Eye, EyeOff } from 'lucide-react'
import { useId, useState, type InputHTMLAttributes, type ReactNode, type Ref } from 'react'
import { cn } from '@/lib/cn'
import { Field, fieldBox, fieldControl, fieldDescriptionId } from './field'

export type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'prefix'> & {
  label?: ReactNode
  helper?: ReactNode
  error?: ReactNode
  /** Ícone lucide à esquerda (16, muted). */
  icon?: LucideIcon
  /** Prefixo inline em mono (ex.: "@", "r/"). */
  prefix?: string
  /** Conteúdo à direita do campo (ex.: ícone de validação). */
  trailing?: ReactNode
  /** Classe do wrapper (label + campo + helper). */
  wrapperClassName?: string
  ref?: Ref<HTMLInputElement>
}

export function Input({
  id,
  label,
  helper,
  error,
  icon: Icon,
  prefix,
  trailing,
  type = 'text',
  className,
  wrapperClassName,
  ...props
}: InputProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const [revealed, setRevealed] = useState(false)
  const isPassword = type === 'password'
  return (
    <Field id={inputId} label={label} helper={helper} error={error} className={wrapperClassName}>
      <div className={cn(fieldBox, 'h-10', className)}>
        {Icon && <Icon aria-hidden />}
        {prefix && <span className="font-mono text-body text-text-secondary">{prefix}</span>}
        <input
          id={inputId}
          type={isPassword && revealed ? 'text' : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={fieldDescriptionId(inputId, { helper, error })}
          className={fieldControl}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            aria-label={revealed ? 'Ocultar senha' : 'Mostrar senha'}
            className="rounded-xs text-text-secondary outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
          >
            {revealed ? <EyeOff aria-hidden className="size-4" /> : <Eye aria-hidden className="size-4" />}
          </button>
        )}
        {trailing}
      </div>
    </Field>
  )
}
