import type { LucideIcon } from 'lucide-react'
import { Code, RefreshCw, Sparkle, Sparkles, User } from 'lucide-react'
import { cn } from '@/lib/cn'
import { originLabel, type Origin } from '@/lib/labels'

const icons: Record<Origin | 'claude', LucideIcon> = {
  web: User,
  mcp: Sparkles,
  claude: Sparkle,
  automation: RefreshCw,
  api: Code,
}

/** Quem criou o item: Você, ChatGPT, Claude, Automático, API. */
export function OriginBadge({
  origin,
  originDetail,
  className,
}: {
  origin: Origin
  originDetail: string | null
  className?: string
}) {
  const Icon = icons[origin === 'mcp' && originDetail?.trim().toLowerCase() === 'claude' ? 'claude' : origin]
  return (
    <span
      className={cn(
        'inline-flex h-5.5 shrink-0 items-center gap-1.25 rounded-xs border border-border bg-surface px-1.75',
        'text-micro font-medium text-text-secondary whitespace-nowrap',
        className,
      )}
    >
      <Icon aria-hidden className="size-2.75" />
      {originLabel(origin, originDetail)}
    </span>
  )
}
