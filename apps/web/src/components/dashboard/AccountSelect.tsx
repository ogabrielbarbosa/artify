'use client'

import { ChevronDown } from 'lucide-react'
import {
  Avatar,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  PlatformIcon,
} from '@/components/ui'
import type { Platform } from '@/lib/platform'

export type AccountOption = { id: string; handle: string; avatarUrl: string | null; own: boolean; platform?: Platform }

/** Seletor de conta do Dashboard: Minha conta (padrão) ou um rival. */
export function AccountSelect({
  options,
  value,
  onChange,
  showPlatform,
}: {
  options: AccountOption[]
  value: string
  onChange: (id: string) => void
  /** Ícone da rede em cada conta (rede global em "Todas"). */
  showPlatform?: boolean
}) {
  const current = options.find((o) => o.id === value) ?? options[0]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Conta do dashboard"
        className="inline-flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-pill border border-border-strong pr-3 pl-1 text-body text-text-primary outline-none hover:bg-accent-surface focus-visible:outline-2 focus-visible:outline-ring md:h-10"
      >
        {current && (
          <span aria-hidden>
            <Avatar name={current.handle} src={current.avatarUrl} size={28} />
          </span>
        )}
        <span className="truncate font-medium">{current?.own ? 'Minha conta' : `@${current?.handle ?? ''}`}</span>
        {current?.own && <span className="hidden truncate text-sm text-text-secondary md:inline">@{current.handle}</span>}
        <ChevronDown aria-hidden className="size-4 shrink-0 text-text-secondary" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 w-64 overflow-y-auto">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.id} value={o.id}>
              <span className="inline-flex items-center gap-2">
                {showPlatform && o.platform && <PlatformIcon platform={o.platform} className="size-3.5 text-text-secondary" />}
                {o.own ? `Minha conta · @${o.handle}` : `@${o.handle}`}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
