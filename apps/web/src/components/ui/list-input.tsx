'use client'

import { X } from 'lucide-react'
import { useId, useState } from 'react'
import { cn } from '@/lib/cn'
import { chipClass } from './chip-group'
import { fieldBox, fieldControl } from './field'

export type ListInputProps = {
  label: string
  helper?: string
  value: string[]
  onChange(v: string[]): void
  max: number
  suggestions?: readonly string[]
  placeholder?: string
  /** Padrão 120. */
  maxLength?: number
}

const has = (list: readonly string[], text: string) => list.some((x) => x.trim().toLowerCase() === text.toLowerCase())

/** Lista de itens curtos: Enter adiciona, sugestões em um clique. */
export function ListInput({
  label,
  helper,
  value,
  onChange,
  max,
  suggestions = [],
  placeholder = 'Digite e aperte Enter',
  maxLength = 120,
}: ListInputProps) {
  const id = useId()
  const [draft, setDraft] = useState('')
  const full = value.length >= max
  const description = full ? `Até ${max}` : helper
  const unused = suggestions.filter((s) => !has(value, s.trim()))

  function add(raw: string) {
    const text = raw.trim()
    if (!text || full || has(value, text)) return
    onChange([...value, text])
  }

  return (
    <div className="flex w-full flex-col gap-2">
      <label htmlFor={id} className="text-body font-medium text-text-primary">
        {label}
      </label>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {value.map((item) => (
            <li key={item}>
              <span className="inline-flex min-h-8 items-center gap-1.5 rounded-pill border border-border-strong bg-muted px-3 text-sm text-text-primary">
                {item}
                <button
                  type="button"
                  aria-label={`Remover ${item}`}
                  onClick={() => onChange(value.filter((x) => x !== item))}
                  className="cursor-pointer rounded-full text-text-secondary hover:text-text-primary"
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className={fieldBox}>
        <input
          id={id}
          value={draft}
          maxLength={maxLength}
          disabled={full}
          placeholder={placeholder}
          aria-describedby={description ? `${id}-description` : undefined}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            add(draft)
            setDraft('')
          }}
          onBlur={() => {
            add(draft)
            setDraft('')
          }}
          className={cn(fieldControl, 'h-10')}
        />
      </div>
      {!full && unused.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {unused.map((s) => (
            <button key={s} type="button" onClick={() => add(s)} className={chipClass}>
              + {s}
            </button>
          ))}
        </div>
      )}
      {description && (
        <p id={`${id}-description`} className="text-caption text-text-tertiary">
          {description}
        </p>
      )}
    </div>
  )
}
