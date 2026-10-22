'use client'

import { X } from 'lucide-react'
import { useId, useState } from 'react'
import { cn } from '@/lib/cn'
import { focusRing } from './button'
import { fieldControl } from './field'

type Option = { value: string; label: string }

export type ChipGroupProps = {
  label: string
  helper?: string
  options: readonly Option[] | readonly string[]
  value: string[]
  onChange(v: string[]): void
  /** Padrão true. Na escolha única, clicar o escolhido desmarca. */
  multiple?: boolean
  max?: number
  allowOther?: boolean
  error?: string
}

export const chipClass = cn(
  'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-pill border border-border px-3 text-sm text-text-secondary',
  'transition-colors hover:bg-accent-surface aria-pressed:border-border-strong aria-pressed:bg-muted aria-pressed:text-text-primary',
  'disabled:pointer-events-none disabled:opacity-50',
  focusRing,
)

function sameText(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

/** Opções clicáveis em chips, com "+ outro" para valores livres. */
export function ChipGroup({
  label,
  helper,
  options,
  value,
  onChange,
  multiple = true,
  max,
  allowOther = false,
  error,
}: ChipGroupProps) {
  const id = useId()
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')
  const opts: Option[] = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o))
  const custom = value.filter((v) => !opts.some((o) => o.value === v))
  const atMax = multiple && max !== undefined && value.length >= max

  function toggle(v: string) {
    if (value.includes(v)) onChange(value.filter((x) => x !== v))
    else if (!multiple) onChange([v])
    else if (!atMax) onChange([...value, v])
  }

  function addOther() {
    const text = draft.trim()
    if (!text) return
    const dup = [...opts.map((o) => o.value), ...opts.map((o) => o.label), ...value].some((x) => sameText(x, text))
    setDraft('')
    if (dup || atMax) return
    onChange(multiple ? [...value, text] : [text])
    setAdding(false)
  }

  const description = error ?? (atMax ? `Até ${max}` : helper)

  return (
    <div className="flex w-full flex-col gap-2">
      <span id={`${id}-label`} className="text-body font-medium text-text-primary">
        {label}
      </span>
      <div
        role="group"
        aria-label={label}
        aria-describedby={description ? `${id}-description` : undefined}
        className="flex flex-wrap gap-2"
      >
        {opts.map((o) => {
          const on = value.includes(o.value)
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              disabled={!on && atMax}
              onClick={() => toggle(o.value)}
              className={chipClass}
            >
              {o.label}
            </button>
          )
        })}
        {custom.map((v) => (
          <button key={v} type="button" aria-pressed onClick={() => toggle(v)} className={chipClass}>
            {v}
            <X aria-hidden className="size-3.5" />
          </button>
        ))}
        {allowOther &&
          (adding ? (
            <input
              autoFocus
              value={draft}
              maxLength={120}
              placeholder="Digite e aperte Enter"
              aria-label={`Outro: ${label}`}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addOther()
                } else if (e.key === 'Escape') {
                  setDraft('')
                  setAdding(false)
                }
              }}
              onBlur={() => {
                if (!draft.trim()) setAdding(false)
              }}
              className={cn(fieldControl, 'h-8 min-w-40 flex-none rounded-pill border border-input-border bg-input px-3 text-sm focus:border-ring')}
            />
          ) : (
            <button type="button" disabled={atMax} onClick={() => setAdding(true)} className={chipClass}>
              + outro
            </button>
          ))}
      </div>
      {description && (
        <p id={`${id}-description`} className={cn('text-caption', error ? 'text-error' : 'text-text-tertiary')}>
          {description}
        </p>
      )}
    </div>
  )
}
