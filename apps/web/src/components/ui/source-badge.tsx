import type { LucideIcon } from 'lucide-react'
import { Bookmark, Lightbulb, MessageSquare, Swords, Telescope, UserRound } from 'lucide-react'
import { cn } from '@/lib/cn'
import type { CardSource } from '@/lib/labels'

const styles: Record<CardSource, { box: string; icon: LucideIcon }> = {
  rival: { box: 'bg-info-muted text-accent-blue', icon: Swords },
  reddit: { box: 'bg-brand-orange-muted text-brand-orange', icon: MessageSquare },
  own: { box: 'bg-brand-muted text-brand', icon: UserRound },
  reference: { box: 'bg-accent-surface text-text-secondary-fg', icon: Bookmark },
  free: { box: 'bg-accent-surface text-text-secondary-fg', icon: Lightbulb },
  research: { box: 'bg-success-muted text-success', icon: Telescope },
}

/** De onde veio a ideia do card: "Inspiração · @fulano", "Reddit · r/x", "Ideia própria". */
export function SourceBadge({
  sourceType,
  label,
  className,
}: {
  sourceType: CardSource
  /** Texto já resolvido pelo chamador. */
  label: string
  className?: string
}) {
  const { box, icon: Icon } = styles[sourceType]
  return (
    <span
      className={cn(
        'inline-flex h-5.5 min-w-0 items-center gap-1.25 rounded-xs px-1.75 text-micro font-medium',
        box,
        className,
      )}
    >
      <Icon aria-hidden className="size-2.75 shrink-0" />
      <span className="truncate">{label}</span>
    </span>
  )
}
