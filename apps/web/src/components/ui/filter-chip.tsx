import type { LucideIcon } from 'lucide-react'
import { ChevronDown } from 'lucide-react'
import type { ButtonHTMLAttributes, Ref } from 'react'
import { cn } from '@/lib/cn'
import { focusRing } from './button'

export type FilterChipProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string
  /** Valor escolhido; mostrado em destaque quando o filtro está ativo ("Todas · 4"). */
  value?: string
  active?: boolean
  icon?: LucideIcon
  /** Mostra `<chevron-down>` (abre um menu). Padrão: true. */
  chevron?: boolean
  ref?: Ref<HTMLButtonElement>
}

/** Botão de filtro em pill; usar como gatilho de DropdownMenu/Popover (`asChild`). */
export function FilterChip({
  label,
  value,
  active = false,
  icon: Icon,
  chevron = true,
  className,
  type,
  ...props
}: FilterChipProps) {
  return (
    <button
      type={type ?? 'button'}
      data-active={active || undefined}
      className={cn(
        'inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-pill border border-border px-3 text-sm text-text-secondary whitespace-nowrap',
        'transition-colors hover:bg-accent-surface data-[active]:border-border-strong data-[active]:bg-muted',
        'disabled:pointer-events-none disabled:opacity-50',
        focusRing,
        className,
      )}
      {...props}
    >
      {Icon && <Icon aria-hidden className="size-3.5" />}
      <span>{label}</span>
      {active && value && <span className="font-medium text-text-primary">{value}</span>}
      {chevron && <ChevronDown aria-hidden className="size-3.5" />}
    </button>
  )
}
