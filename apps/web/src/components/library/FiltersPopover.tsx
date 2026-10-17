'use client'

import { ArrowDownUp, Calendar, Clock, Eye, Flame, MessageCircle, SlidersHorizontal, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button, FilterChip, Input, Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui'
import { cn } from '@/lib/cn'
import { TIME_ZONE } from '@/lib/format'
import { LABELS, type AnalysisStatus, type OutlierTier, type PostFormat } from '@/lib/labels'
import { formatsFor, type PostSort } from '@/lib/library-url'
import type { PeriodValue } from '@/lib/period'
import { PLATFORM_LABEL, type Platform, type PlatformFilter } from '@/lib/platform'

export const TIERS: (OutlierTier | 'none')[] = ['viral', 'hit', 'above_average', 'average', 'below_average', 'none']
export const ANALYSIS: AnalysisStatus[] = ['done', 'pending', 'failed']

export const SORT_OPTIONS: { value: PostSort; label: string; icon: typeof Clock }[] = [
  { value: 'recent', label: 'Mais recentes', icon: Clock },
  { value: 'views', label: 'Mais views', icon: Eye },
  { value: 'outlier', label: 'Maior outlier', icon: Flame },
  { value: 'comments', label: 'Mais comentários', icon: MessageCircle },
]
const sortLabel = (v: PostSort) => SORT_OPTIONS.find((o) => o.value === v)!.label

/** O que o popover edita: ordenação, rede (`?rede=`) e os filtros da lista. */
export type PostFilterValues = {
  sort: PostSort
  platform: PlatformFilter
  format: PostFormat[]
  period?: PeriodValue
  tier: (OutlierTier | 'none')[]
  analysis: AnalysisStatus[]
}

type PeriodChoice = 'all' | PeriodValue['preset']
const PERIODS: { value: PeriodChoice; label: string; icon?: typeof Calendar }[] = [
  { value: 'all', label: 'Todos' },
  { value: '7d', label: '7 dias' },
  { value: '30d', label: '30 dias' },
  { value: '90d', label: '90 dias' },
  { value: 'custom', label: 'Personalizado', icon: Calendar },
]

/** `2026-10-12` → `12/10`. */
const dayMonth = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`

export function periodLabel(p: PeriodValue): string {
  return p.preset === 'custom' ? `${dayMonth(p.from)} – ${dayMonth(p.to)}` : PERIODS.find((o) => o.value === p.preset)!.label
}

const EMPTY: PostFilterValues = {
  sort: 'recent',
  platform: null,
  format: [],
  period: undefined,
  tier: [],
  analysis: [],
}

/** Quantos filtros estão aplicados (cada valor conta um; a ordenação não é filtro). */
export function countFilters(v: PostFilterValues): number {
  return v.format.length + v.tier.length + v.analysis.length + (v.period ? 1 : 0) + (v.platform ? 1 : 0)
}

function todaySP(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date())
}

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="text-caption font-medium text-text-tertiary">{title}</h3>
      {children}
    </section>
  )
}

const pillClass = cn(
  'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-pill border border-border px-3 text-sm text-text-secondary transition-colors',
  'hover:bg-accent-surface hover:text-text-primary',
  'aria-pressed:border-border-strong aria-pressed:bg-accent-surface aria-pressed:font-medium aria-pressed:text-text-primary',
  'aria-checked:border-border-strong aria-checked:bg-accent-surface aria-checked:font-medium aria-checked:text-text-primary',
  'outline-none focus-visible:outline-2 focus-visible:outline-ring',
)

/** Pílula liga/desliga de um filtro de várias escolhas. */
function TogglePill({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} className={pillClass}>
      {children}
    </button>
  )
}

/** Pílulas de escolha única (rede, período): quebram linha em vez de rolar. */
function SinglePills<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { value: T; label: string; icon?: typeof Calendar }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(({ value: v, label: text, icon: Icon }) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)} className={pillClass}>
          {Icon && <Icon aria-hidden className="size-3.25" />}
          {text}
        </button>
      ))}
    </div>
  )
}

function MultiPills<T extends string>({
  options,
  value,
  label,
  onChange,
}: {
  options: T[]
  value: T[]
  label: (v: T) => string
  onChange: (v: T[]) => void
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <TogglePill key={o} pressed={value.includes(o)} onClick={() => onChange(toggle(value, o))}>
          {label(o)}
        </TogglePill>
      ))}
    </div>
  )
}

/** Corpo do popover: rascunho local; só vai para a URL no "Aplicar". */
function FiltersForm({
  initial,
  platforms,
  onApply,
}: {
  initial: PostFilterValues
  platforms: Platform[]
  onApply: (v: PostFilterValues) => void
}) {
  const [draft, setDraft] = useState(initial)
  const set = (patch: Partial<PostFilterValues>) => setDraft((d) => ({ ...d, ...patch }))
  const today = todaySP()
  const [from, setFrom] = useState(initial.period?.preset === 'custom' ? initial.period.from : '')
  const [to, setTo] = useState(initial.period?.preset === 'custom' ? initial.period.to : today)
  const custom = draft.period?.preset === 'custom'
  const invalid = custom && (!from || !to || from > to)

  const pickPeriod = (choice: PeriodChoice) => {
    if (choice === 'all') set({ period: undefined })
    else if (choice === 'custom') set({ period: { preset: 'custom', from, to } })
    else set({ period: { preset: choice } })
  }
  const apply = () => {
    if (invalid) return
    // Formatos que a rede escolhida não tem saem do filtro.
    const allowed = formatsFor(draft.platform)
    onApply({
      ...draft,
      // O LinkedIn não tem views: lá a ordem por views vira a do outlier.
      sort: draft.platform === 'linkedin' && draft.sort === 'views' ? 'outlier' : draft.sort,
      format: draft.format.filter((f) => allowed.includes(f)),
      period: custom ? { preset: 'custom', from, to } : draft.period,
    })
  }

  return (
    <div className="flex flex-col">
      <div className="flex max-h-[min(34rem,calc(var(--radix-popover-content-available-height)-4rem))] flex-col gap-4 overflow-y-auto p-4">
        <Section title="Ordenar por">
          <SinglePills<PostSort>
            label="Ordenar por"
            value={draft.platform === 'linkedin' && draft.sort === 'views' ? 'outlier' : draft.sort}
            onChange={(sort) => set({ sort })}
            options={draft.platform === 'linkedin' ? SORT_OPTIONS.filter((o) => o.value !== 'views') : SORT_OPTIONS}
          />
        </Section>
        {platforms.length > 1 && (
          <Section title="Rede">
            <SinglePills<'all' | Platform>
              label="Rede"
              value={draft.platform ?? 'all'}
              onChange={(v) => set({ platform: v === 'all' ? null : v })}
              options={[{ value: 'all', label: 'Todas' }, ...platforms.map((p) => ({ value: p, label: PLATFORM_LABEL[p] }))]}
            />
          </Section>
        )}
        <Section title="Período">
          <SinglePills<PeriodChoice> label="Período" value={draft.period?.preset ?? 'all'} onChange={pickPeriod} options={PERIODS} />
          {custom && (
            <div className="grid grid-cols-2 gap-2">
              <Input type="date" label="De" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} />
              <Input type="date" label="Até" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} />
            </div>
          )}
        </Section>
        <Section title="Formato">
          <MultiPills
            options={formatsFor(draft.platform)}
            value={draft.format}
            label={(f) => LABELS.postFormat[f]}
            onChange={(format) => set({ format })}
          />
        </Section>
        <Section title="Outlier">
          <MultiPills options={TIERS} value={draft.tier} label={(t) => LABELS.outlierTier[t]} onChange={(tier) => set({ tier })} />
        </Section>
        <Section title="Análise">
          <MultiPills
            options={ANALYSIS}
            value={draft.analysis}
            label={(a) => LABELS.analysisStatus[a]}
            onChange={(analysis) => set({ analysis })}
          />
        </Section>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setDraft(EMPTY)}
        >
          Limpar
        </Button>
        <div className="flex gap-2">
          <PopoverClose asChild>
            <Button variant="outline" size="sm">
              Cancelar
            </Button>
          </PopoverClose>
          <Button size="sm" onClick={apply} disabled={invalid}>
            Aplicar
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Botão "Filtros" que abre o popover com ordenação, rede, período, formato, outlier e análise. */
export function FiltersPopover({
  value,
  platforms,
  onApply,
}: {
  value: PostFilterValues
  /** Redes da company; com uma só, a seção Rede some. */
  platforms: Platform[]
  onApply: (v: PostFilterValues) => void
}) {
  const [open, setOpen] = useState(false)
  const count = countFilters(value)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FilterChip
          label="Filtros"
          icon={SlidersHorizontal}
          chevron={false}
          value={String(count)}
          active={count > 0}
          aria-label={`Filtros e ordenação${count ? ` · ${count} aplicados` : ''} · ${sortLabel(value.sort)}`}
          // No celular fica só o ícone e o número, para a barra caber numa linha.
          className="h-10 px-4 max-sm:px-3 max-sm:[&>span:first-of-type]:hidden"
        />
      </PopoverTrigger>
      <PopoverContent aria-label="Filtros" className="w-[min(24rem,calc(100vw-2rem))] p-0">
        {/* Remonta a cada abertura: o rascunho parte do que está aplicado. */}
        {open && (
          <FiltersForm
            initial={value}
            platforms={platforms}
            onApply={(v) => {
              onApply(v)
              setOpen(false)
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  )
}

/** Etiqueta pequena de um filtro aplicado, com "×" para tirar só ele. */
function AppliedTag({ label, icon: Icon, onRemove }: { label: string; icon?: typeof X; onRemove: () => void }) {
  return (
    <span className="inline-flex h-6 items-center gap-1 rounded-pill border border-border bg-muted pr-1 pl-2.5 text-xs text-text-primary">
      {Icon && <Icon aria-hidden className="size-3 text-text-tertiary" />}
      {label}
      <button
        type="button"
        aria-label={`Remover filtro ${label}`}
        onClick={onRemove}
        className="grid size-4 cursor-pointer place-items-center rounded-pill text-text-tertiary outline-none hover:bg-accent-surface hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
      >
        <X aria-hidden className="size-3" />
      </button>
    </span>
  )
}

/** Filtros aplicados (e a ordenação, quando não é a padrão) em etiquetas; "Limpar" volta tudo ao padrão. */
export function AppliedFilters({ value, onChange }: { value: PostFilterValues; onChange: (v: PostFilterValues) => void }) {
  if (countFilters(value) === 0 && value.sort === 'recent') return null
  const set = (patch: Partial<PostFilterValues>) => onChange({ ...value, ...patch })
  return (
    <ul aria-label="Filtros aplicados" className="flex flex-wrap items-center gap-1.5">
      {value.sort !== 'recent' && (
        <li>
          <AppliedTag label={sortLabel(value.sort)} icon={ArrowDownUp} onRemove={() => set({ sort: 'recent' })} />
        </li>
      )}
      {value.platform && (
        <li>
          <AppliedTag label={PLATFORM_LABEL[value.platform]} onRemove={() => set({ platform: null })} />
        </li>
      )}
      {value.period && (
        <li>
          <AppliedTag label={periodLabel(value.period)} onRemove={() => set({ period: undefined })} />
        </li>
      )}
      {value.format.map((f) => (
        <li key={f}>
          <AppliedTag label={LABELS.postFormat[f]} onRemove={() => set({ format: value.format.filter((x) => x !== f) })} />
        </li>
      ))}
      {value.tier.map((t) => (
        <li key={t}>
          <AppliedTag label={LABELS.outlierTier[t]} onRemove={() => set({ tier: value.tier.filter((x) => x !== t) })} />
        </li>
      ))}
      {value.analysis.map((a) => (
        <li key={a}>
          <AppliedTag
            label={LABELS.analysisStatus[a]}
            onRemove={() => set({ analysis: value.analysis.filter((x) => x !== a) })}
          />
        </li>
      ))}
      <li>
        <button
          type="button"
          onClick={() => onChange(EMPTY)}
          className="cursor-pointer rounded-xs px-1 text-xs text-text-secondary underline-offset-2 outline-none hover:text-text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          Limpar
        </button>
      </li>
    </ul>
  )
}
