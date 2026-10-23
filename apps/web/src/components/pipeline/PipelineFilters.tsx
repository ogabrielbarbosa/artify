'use client'

import type { LucideIcon } from 'lucide-react'
import { CalendarClock, Lightbulb, Shapes, UserRound } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  FilterChip,
} from '@/components/ui'
import { formatCompact } from '@/lib/format'
import { CARD_FORMATS, LABELS, originLabel, type CardFormat, type CardSource, type Origin, type PlatformName } from '@/lib/labels'
import type { PipelineFilters as Filters } from '@/lib/queries/pipeline'

/** Formatos da rede; em "Todas", os de todas as redes (sem repetir). */
export const formatsFor = (platform: PlatformName | null): CardFormat[] =>
  platform ? [...CARD_FORMATS[platform]] : [...new Set(Object.values(CARD_FORMATS).flat())]
/** `rival` responde pelos perfis de inspiração: no quadro, junta `rival` e `reference` (mesmo rótulo). */
const SOURCES: CardSource[] = ['own', 'rival', 'research', 'reddit', 'free']
const ORIGINS: Origin[] = ['web', 'mcp', 'automation', 'api']
const PUBLISH_FILTERS: ('scheduled' | 'failed')[] = ['scheduled', 'failed']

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

/** Filtros do topo da Pipeline (mapa §5): formato (os da rede), fonte da ideia e criado por; total de cards à direita. */
export function PipelineFilters({
  value,
  platform = null,
  total,
  onChange,
}: {
  value: Filters
  /** Rede do filtro global (`?rede=`): decide os formatos oferecidos. */
  platform?: PlatformName | null
  total: number | null
  onChange: (f: Filters) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <OneOf
        label="Formato"
        icon={Shapes}
        options={formatsFor(platform)}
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
      <OneOf
        label="Publicação"
        icon={CalendarClock}
        options={PUBLISH_FILTERS}
        value={value.publishStatus}
        optionLabel={(p) => (p === 'scheduled' ? 'Agendados' : 'Com falha')}
        allLabel="Todos"
        onChange={(publishStatus) => onChange({ ...value, publishStatus })}
      />
      {total !== null && (
        <span className="ml-auto text-sm text-text-tertiary">
          {formatCompact(total)} {total === 1 ? 'card' : 'cards'}
        </span>
      )}
    </div>
  )
}
