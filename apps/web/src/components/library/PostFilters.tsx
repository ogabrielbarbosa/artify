'use client'

import { ArrowDownUp, AtSign, Clock, Eye, Flame, MessageCircle } from 'lucide-react'
import { PeriodSelect } from '@/components/shell/PeriodSelect'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  FilterChip,
} from '@/components/ui'
import { formatCompact } from '@/lib/format'
import { LABELS, type AnalysisStatus, type OutlierTier } from '@/lib/labels'
import { formatsFor, type LibraryState, type PostKind, type PostSort } from '@/lib/library-url'
import { accountLabel, type PlatformFilter } from '@/lib/platform'
import { useAccounts } from '@/lib/queries/connections'
import { useWorkspace } from '@/lib/workspace'

const TIERS: (OutlierTier | 'none')[] = ['viral', 'hit', 'above_average', 'average', 'below_average', 'none']
const ANALYSIS: AnalysisStatus[] = ['done', 'pending', 'failed']

export const SORT_OPTIONS: { value: PostSort; label: string; icon: typeof Clock }[] = [
  { value: 'recent', label: 'Mais recentes', icon: Clock },
  { value: 'views', label: 'Mais views', icon: Eye },
  { value: 'outlier', label: 'Maior outlier', icon: Flame },
  { value: 'comments', label: 'Mais comentários', icon: MessageCircle },
]

/** "Reel" · "Reel, Carrossel" · "3 faixas". */
function summary<T extends string>(values: T[], label: (v: T) => string, plural: string): string | undefined {
  if (values.length === 0) return undefined
  if (values.length <= 2) return values.map(label).join(', ')
  return `${values.length} ${plural}`
}

function toggle<T>(list: T[], value: T, on: boolean): T[] {
  return on ? [...list, value] : list.filter((v) => v !== value)
}

function MultiFilter<T extends string>({
  label,
  options,
  value,
  optionLabel,
  plural,
  onChange,
}: {
  label: string
  options: T[]
  value: T[]
  optionLabel: (v: T) => string
  plural: string
  onChange: (v: T[]) => void
}) {
  const text = summary(value, optionLabel, plural)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <FilterChip label={label} value={text} active={value.length > 0} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        {options.map((o) => (
          <DropdownMenuCheckboxItem
            key={o}
            checked={value.includes(o)}
            onCheckedChange={(on) => onChange(toggle(value, o, on === true))}
          >
            {optionLabel(o)}
          </DropdownMenuCheckboxItem>
        ))}
        {value.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onChange([])}>Limpar</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function AccountFilter({
  kind,
  platform,
  value,
  onChange,
}: {
  kind: PostKind
  platform: PlatformFilter
  value?: string
  onChange: (id?: string) => void
}) {
  const { companyId } = useWorkspace()
  const all = useAccounts(companyId, kind).data ?? []
  const accounts = platform ? all.filter((a) => a.platform === platform) : all
  const current = accounts.find((a) => a.id === value)
  const text = current ? accountLabel(current) : value ? 'Uma conta' : `Todas · ${accounts.length}`
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <FilterChip label="Conta" value={text} active icon={AtSign} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-64 overflow-y-auto">
        <DropdownMenuRadioGroup value={value ?? ''} onValueChange={(v) => onChange(v || undefined)}>
          <DropdownMenuRadioItem value="">Todas</DropdownMenuRadioItem>
          {accounts.map((a) => (
            <DropdownMenuRadioItem key={a.id} value={a.id}>
              {accountLabel(a)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function SortMenu({
  value,
  platform = null,
  onChange,
}: {
  value: PostSort
  platform?: PlatformFilter
  onChange: (v: PostSort) => void
}) {
  // O LinkedIn não expõe views: lá a ordenação por views não existe.
  const options = platform === 'linkedin' ? SORT_OPTIONS.filter((o) => o.value !== 'views') : SORT_OPTIONS
  const current = SORT_OPTIONS.find((o) => o.value === value)!
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <FilterChip label={current.label} icon={ArrowDownUp} aria-label={`Ordenar por: ${current.label}`} className="text-text-primary" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56">
        <DropdownMenuLabel>Ordenar por</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as PostSort)}>
          {options.map(({ value: v, label, icon: Icon }) => (
            <DropdownMenuRadioItem key={v} value={v}>
              <span className="inline-flex items-center gap-2.5">
                <Icon aria-hidden className="size-3.5 text-text-secondary" />
                {label}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Barra de filtros da lista de posts (mapa §4.1): conta, formato, período, outlier, análise, total e ordenação. */
export function PostFilters({
  state,
  kind,
  platform,
  total,
  onChange,
}: {
  state: LibraryState
  kind: PostKind
  /** Rede do seletor global (`null` = Todas). */
  platform: PlatformFilter
  /** Total que casa com os filtros; nulo enquanto carrega. */
  total: number | null
  onChange: (patch: Partial<LibraryState>) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {kind !== 'own' && (
        <AccountFilter kind={kind} platform={platform} value={state.accountId} onChange={(accountId) => onChange({ accountId })} />
      )}
      <MultiFilter
        label="Formato"
        options={formatsFor(platform)}
        value={state.format}
        optionLabel={(f) => LABELS.postFormat[f]}
        plural="formatos"
        onChange={(format) => onChange({ format })}
      />
      <PeriodSelect allowAll value={state.period ?? null} onChange={(p) => onChange({ period: p ?? undefined })} />
      <MultiFilter
        label="Outlier"
        options={TIERS}
        value={state.tier}
        optionLabel={(t) => LABELS.outlierTier[t]}
        plural="faixas"
        onChange={(tier) => onChange({ tier })}
      />
      <MultiFilter
        label="Análise"
        options={ANALYSIS}
        value={state.analysis}
        optionLabel={(a) => LABELS.analysisStatus[a]}
        plural="estados"
        onChange={(analysis) => onChange({ analysis })}
      />
      <div className="ml-auto flex items-center gap-2">
        {total !== null && (
          <span className="text-sm text-text-tertiary">
            {formatCompact(total)} {total === 1 ? 'post' : 'posts'}
          </span>
        )}
        <SortMenu value={state.sort} platform={platform} onChange={(sort) => onChange({ sort })} />
      </div>
    </div>
  )
}
