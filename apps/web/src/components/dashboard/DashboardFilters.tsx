'use client'

import { Check, SlidersHorizontal } from 'lucide-react'
import type { ReactNode } from 'react'
import { Avatar, FilterChip, PlatformIcon, Popover, PopoverContent, PopoverTrigger } from '@/components/ui'
import { usePickPlatform } from '@/components/shell/PlatformSelect'
import { cn } from '@/lib/cn'
import { PLATFORM_LABEL, usePlatformFilter, usePlatforms, type Platform } from '@/lib/platform'

export type AccountOption = { id: string; handle: string; avatarUrl: string | null; own: boolean; platform?: Platform }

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
  'aria-checked:border-border-strong aria-checked:bg-accent-surface aria-checked:font-medium aria-checked:text-text-primary',
  'outline-none focus-visible:outline-2 focus-visible:outline-ring',
)

/**
 * Filtros do Dashboard num popover: a rede (`?rede=`, global) e a conta (Minha conta ou um rival).
 * O período fica de fora, como o filtro grande do cabeçalho. Cada escolha vale na hora.
 * Sem contas (empty state) só a rede aparece; com uma rede só e sem contas, o botão some.
 */
export function DashboardFilters({
  options = [],
  value,
  onChange,
}: {
  options?: AccountOption[]
  value?: string
  onChange?: (id: string) => void
}) {
  const { data: platforms } = usePlatforms()
  const platform = usePlatformFilter()
  const pickPlatform = usePickPlatform()
  const showPlatforms = (platforms?.length ?? 0) > 1
  if (!showPlatforms && options.length === 0) return null

  const current = options.find((o) => o.id === value) ?? options[0]
  const rival = current && !current.own ? current : null
  const summary = [rival && `@${rival.handle}`, platform && PLATFORM_LABEL[platform]].filter(Boolean).join(' · ')
  const showPlatformIcon = platform === null && showPlatforms

  return (
    <Popover>
      <PopoverTrigger asChild>
        <FilterChip
          label="Filtros"
          icon={SlidersHorizontal}
          chevron
          value={summary}
          active={summary !== ''}
          aria-label={`Filtros do dashboard · ${summary || 'Minha conta · Todas as redes'}`}
          className="h-9 px-3.5 md:h-10 md:px-4"
        />
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Filtros do dashboard" className="flex w-[min(20rem,calc(100vw-2rem))] flex-col gap-4 p-4">
        {showPlatforms && platforms && (
          <Section title="Rede">
            <div role="radiogroup" aria-label="Rede" className="flex flex-wrap gap-1.5">
              {[null, ...platforms].map((p) => (
                <button
                  key={p ?? 'all'}
                  type="button"
                  role="radio"
                  aria-checked={platform === p}
                  onClick={() => pickPlatform(p)}
                  className={pillClass}
                >
                  {p && <PlatformIcon platform={p} className="size-3.25" />}
                  {p ? PLATFORM_LABEL[p] : 'Todas'}
                </button>
              ))}
            </div>
          </Section>
        )}
        {options.length > 0 && current && (
          <Section title="Conta">
            <div role="radiogroup" aria-label="Conta" className="-mx-2 flex max-h-72 flex-col overflow-y-auto">
              {options.map((o) => {
                const checked = o.id === current.id
                return (
                  <button
                    key={o.id}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    onClick={() => onChange?.(o.id)}
                    className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-sm px-2 text-left text-sm text-text-secondary outline-none hover:bg-accent-surface hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring aria-checked:text-text-primary"
                  >
                    <span aria-hidden>
                      <Avatar name={o.handle} src={o.avatarUrl} size={24} />
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {o.own ? (
                        <>
                          <span className="font-medium">Minha conta</span> <span className="text-text-tertiary">@{o.handle}</span>
                        </>
                      ) : (
                        `@${o.handle}`
                      )}
                    </span>
                    {showPlatformIcon && o.platform && <PlatformIcon platform={o.platform} className="size-3.5 shrink-0 text-text-tertiary" />}
                    {checked && <Check aria-hidden className="size-4 shrink-0 text-text-primary" />}
                  </button>
                )
              })}
            </div>
          </Section>
        )}
      </PopoverContent>
    </Popover>
  )
}
