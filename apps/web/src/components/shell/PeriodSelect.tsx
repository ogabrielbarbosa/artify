'use client'

import { Calendar, ChevronDown } from 'lucide-react'
import { Popover as PopoverPrimitive } from 'radix-ui'
import { useState, type FormEvent } from 'react'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Input,
  Popover,
  PopoverContent,
  Segmented,
} from '@/components/ui'
import { cn } from '@/lib/cn'
import { TIME_ZONE } from '@/lib/format'
import type { PeriodValue } from '@/lib/period'

export type { PeriodValue } from '@/lib/period'
export { periodRange } from '@/lib/period'

type Preset = PeriodValue['preset']

const OPTIONS: { value: Preset; label: string; icon?: typeof Calendar }[] = [
  { value: '7d', label: '7 dias' },
  { value: '30d', label: '30 dias' },
  { value: '90d', label: '90 dias' },
  { value: 'custom', label: 'Personalizado', icon: Calendar },
]

/** Hoje em São Paulo, `YYYY-MM-DD` (o `<input type="date">` não sabe de fuso). */
function todaySP(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date())
}

function CustomRangeForm({ value, onApply }: { value: PeriodValue; onApply: (v: PeriodValue) => void }) {
  const today = todaySP()
  const [from, setFrom] = useState(value.preset === 'custom' ? value.from : '')
  const [to, setTo] = useState(value.preset === 'custom' ? value.to : today)
  const invalid = !from || !to || from > to
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!invalid) onApply({ preset: 'custom', from, to })
  }
  return (
    <form onSubmit={submit} className="flex w-64 flex-col gap-3">
      <Input type="date" label="De" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} required />
      <Input type="date" label="Até" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} required />
      <Button type="submit" size="sm" disabled={invalid}>
        Aplicar
      </Button>
    </form>
  )
}

/** Seletor de período: Segmented "7 dias · 30 dias · 90 dias · Personalizado" (pill compacta no celular). */
export function PeriodSelect({
  value,
  onChange,
  className,
}: {
  value: PeriodValue
  onChange: (v: PeriodValue) => void
  className?: string
}) {
  const [customOpen, setCustomOpen] = useState(false)
  const pick = (preset: Preset) => {
    if (preset === 'custom') setCustomOpen(true)
    else onChange({ preset })
  }
  const apply = (v: PeriodValue) => {
    onChange(v)
    setCustomOpen(false)
  }
  const current = OPTIONS.find((o) => o.value === value.preset)!

  return (
    <Popover open={customOpen} onOpenChange={setCustomOpen}>
      {/* Âncora do popover do personalizado; quem abre é o segmento "Personalizado". */}
      <PopoverPrimitive.Anchor asChild>
        <div className={cn('inline-flex', className)}>
          <Segmented
            label="Período"
            options={OPTIONS}
            value={value.preset}
            onValueChange={pick}
            className="hidden md:inline-flex"
          />
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Período"
              className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-pill border border-border-strong px-3.5 text-body text-text-primary outline-none focus-visible:outline-2 focus-visible:outline-ring md:hidden"
            >
              <Calendar aria-hidden className="size-4 text-text-secondary" />
              {current.label}
              <ChevronDown aria-hidden className="size-4 text-text-secondary" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-48">
              <DropdownMenuRadioGroup value={value.preset} onValueChange={(v) => pick(v as Preset)}>
                {OPTIONS.map((o) => (
                  <DropdownMenuRadioItem key={o.value} value={o.value}>
                    {o.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </PopoverPrimitive.Anchor>
      <PopoverContent align="end" aria-label="Período personalizado" onOpenAutoFocus={(e) => e.preventDefault()}>
        <CustomRangeForm value={value} onApply={apply} />
      </PopoverContent>
    </Popover>
  )
}
