'use client'

import type { LucideIcon } from 'lucide-react'
import { Lightbulb, Shapes, UserRound } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  FilterChip,
} from '@/components/ui'
import { formatCompact } from '@/lib/format'
import { LABELS, originLabel, type CardFormat, type CardSource, type Origin } from '@/lib/labels'
import type { PipelineFilters as Filters } from '@/lib/queries/pipeline'

const FORMATS: CardFormat[] = ['reel', 'carousel']
const SOURCES: CardSource[] = ['own', 'rival', 'reference', 'reddit', 'free']
const ORIGINS: Origin[] = ['web', 'mcp', 'automation', 'api']

function OneOf<T extends string>({
  label,
  icon,
  options,
  value,
  optionLabel,
  allLabel,
  showAll = false,
  onChange,
}: {
  label: string
  icon: LucideIcon
  options: T[]
  value?: T
  optionLabel: (v: T) => string
  allLabel: string
  /** Mostra "Todos" no chip mesmo sem filtro ("Criado por · Todos", como no design). */
  showAll?: boolean
  onChange: (v?: T) => void
}) {
  const text = value ? optionLabel(value) : showAll ? allLabel : undefined
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <FilterChip label={label} icon={icon} value={text} active={Boolean(value) || showAll} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuRadioGroup value={value ?? ''} onValueChange={(v) => onChange((v || undefined) as T | undefined)}>
          <DropdownMenuRadioItem value="">{allLabel}</DropdownMenuRadioItem>
          {options.map((o) => (
            <DropdownMenuRadioItem key={o} value={o}>
              {optionLabel(o)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Filtros do topo da Pipeline (mapa §5): formato, fonte da ideia e criado por; total de cards à direita. */
export function PipelineFilters({
  value,
  total,
  onChange,
}: {
  value: Filters
  total: number | null
  onChange: (f: Filters) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <OneOf
        label="Formato"
        icon={Shapes}
        options={FORMATS}
        value={value.format}
        optionLabel={(f) => LABELS.cardFormat[f]}
        allLabel="Todos"
        onChange={(format) => onChange({ ...value, format })}
      />
      <OneOf
        label="Fonte da ideia"
        icon={Lightbulb}
        options={SOURCES}
        value={value.sourceType}
        optionLabel={(s) => LABELS.cardSource[s]}
        allLabel="Todas"
        onChange={(sourceType) => onChange({ ...value, sourceType })}
      />
      <OneOf
        label="Criado por"
        icon={UserRound}
        options={ORIGINS}
        value={value.origin}
        optionLabel={(o) => originLabel(o, null)}
        allLabel="Todos"
        showAll
        onChange={(origin) => onChange({ ...value, origin })}
      />
      {total !== null && (
        <span className="ml-auto text-sm text-text-tertiary">
          {formatCompact(total)} {total === 1 ? 'card' : 'cards'}
        </span>
      )}
    </div>
  )
}
