'use client'

import { AtSign } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  FilterChip,
} from '@/components/ui'
import { formatCompact } from '@/lib/format'
import type { LibraryState, PostKind } from '@/lib/library-url'
import { accountLabel, usePlatforms, type PlatformFilter } from '@/lib/platform'
import { useAccounts } from '@/lib/queries/connections'
import { useWorkspace } from '@/lib/workspace'
import { AppliedFilters, countFilters, FiltersPopover, type PostFilterValues } from './FiltersPopover'

function AccountFilter({
  kinds,
  platform,
  value,
  onChange,
}: {
  kinds: PostKind[]
  platform: PlatformFilter
  value?: string
  onChange: (id?: string) => void
}) {
  const { companyId } = useWorkspace()
  const all = (useAccounts(companyId).data ?? []).filter((a) => kinds.includes(a.kind))
  const accounts = platform ? all.filter((a) => a.platform === platform) : all
  const current = accounts.find((a) => a.id === value)
  const text = current ? accountLabel(current) : value ? 'Uma conta' : `Todas · ${accounts.length}`
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* No celular some a palavra "Conta" (o @ já diz): cabe tudo numa linha. */}
        <FilterChip
          label="Conta"
          value={text}
          active
          icon={AtSign}
          aria-label={`Conta: ${text}`}
          className="h-10 min-w-0 px-4 max-sm:px-3 max-sm:[&>span:first-of-type]:hidden"
        />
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

/** Filtros da rede/lista no formato do popover. */
function valuesOf(state: LibraryState, platform: PlatformFilter): PostFilterValues {
  return { sort: state.sort, platform, format: state.format, period: state.period, tier: state.tier, analysis: state.analysis }
}

type OnChange = (patch: Partial<LibraryState>, platform?: PlatformFilter) => void

/** Aplica o que veio do popover/etiquetas; trocar de rede solta a conta escolhida (ela é de uma rede só). */
function applyWith(state: LibraryState, platform: PlatformFilter, onChange: OnChange) {
  return ({ platform: next, ...patch }: PostFilterValues) => {
    const accountId = next === platform ? state.accountId : undefined
    onChange({ ...patch, accountId }, next)
  }
}

/**
 * Controles da barra da lista de posts (mapa §4.1), na mesma linha da busca: conta (perfis de
 * inspiração) e o botão "Filtros", cujo popover reúne ordenação, rede, período, formato, outlier e análise.
 */
export function PostFilterControls({
  state,
  kinds,
  platform,
  onChange,
}: {
  state: LibraryState
  kinds: PostKind[]
  /** Rede do seletor global (`null` = Todas). */
  platform: PlatformFilter
  /** `platform` ausente mantém a rede; `null` volta para Todas. */
  onChange: OnChange
}) {
  const { data: platforms } = usePlatforms()
  return (
    <>
      {!kinds.includes('own') && (
        <AccountFilter kinds={kinds} platform={platform} value={state.accountId} onChange={(accountId) => onChange({ accountId })} />
      )}
      <FiltersPopover value={valuesOf(state, platform)} platforms={platforms ?? []} onApply={applyWith(state, platform, onChange)} />
    </>
  )
}

/** Etiquetas do que está aplicado e o total; some quando não há filtro nem ordenação fora do padrão. */
export function AppliedFiltersRow({
  state,
  platform,
  total,
  onChange,
}: {
  state: LibraryState
  platform: PlatformFilter
  /** Total que casa com os filtros; nulo enquanto carrega. */
  total: number | null
  onChange: OnChange
}) {
  const values = valuesOf(state, platform)
  if (countFilters(values) === 0 && values.sort === 'recent') return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      <AppliedFilters value={values} onChange={applyWith(state, platform, onChange)} />
      {total !== null && (
        <span className="ml-auto text-xs text-text-tertiary">
          {formatCompact(total)} {total === 1 ? 'post' : 'posts'}
        </span>
      )}
    </div>
  )
}
