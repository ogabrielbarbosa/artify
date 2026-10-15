'use client'

import type { LucideIcon } from 'lucide-react'
import { Plus } from 'lucide-react'
import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui'
import { cn } from '@/lib/cn'

/** Cabeçalho de seção de Conexões: título 18 display + descrição 13 muted, ações à direita. */
export function SectionHeader({
  id,
  title,
  description,
  actions,
}: {
  id: string
  title: string
  description: string
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between md:gap-6">
      <div className="flex min-w-0 flex-col gap-1">
        <h2 id={id} className="font-display text-[18px] leading-6 font-medium text-text-primary">
          {title}
        </h2>
        <p className="text-sm text-text-secondary">{description}</p>
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/** Lista em card r 12 com divisórias (Referências, Subreddits). */
export function ListCard({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="flex flex-col divide-y divide-border overflow-hidden rounded-md border border-border bg-surface">
      {children}
    </ul>
  )
}

export type PillAddFormProps = {
  /** Nome acessível do campo. */
  label: string
  placeholder: string
  icon?: LucideIcon
  /** Prefixo em mono (ex.: "r/"). */
  prefix?: string
  pending: boolean
  error: string | null
  /** Devolve `true` quando adicionou (o campo limpa). */
  onAdd: (value: string) => Promise<boolean>
  onChange: () => void
  className?: string
}

/** Campo pill com o botão "Adicionar" dentro (rivais, subreddits). */
export function PillAddForm({ label, placeholder, icon: Icon, prefix, pending, error, onAdd, onChange, className }: PillAddFormProps) {
  const [value, setValue] = useState('')
  const inputId = useId()
  const errorId = `${inputId}-error`

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending || !value.trim()) return
    if (await onAdd(value)) setValue('')
  }

  return (
    <form onSubmit={submit} noValidate className={cn('flex w-full flex-col gap-1.5 md:w-75', className)}>
      <div
        className={cn(
          'flex h-9.5 items-center gap-2 rounded-pill border bg-input py-1 pr-1 pl-3.5',
          'focus-within:outline-2 focus-within:outline-ring',
          error ? 'border-error' : 'border-input-border',
        )}
      >
        {Icon && <Icon aria-hidden className="size-4 shrink-0 text-text-tertiary" />}
        {prefix && <span className="font-mono text-body text-text-tertiary">{prefix}</span>}
        <input
          id={inputId}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            onChange()
          }}
          placeholder={placeholder}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent text-body text-text-primary outline-none placeholder:text-text-tertiary"
        />
        <Button type="submit" size="sm" icon={Plus} loading={pending} className="h-7.5">
          Adicionar
        </Button>
      </div>
      {error && (
        <p id={errorId} role="alert" className="px-3.5 text-caption text-error">
          {error}
        </p>
      )}
    </form>
  )
}
