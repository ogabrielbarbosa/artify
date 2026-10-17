import type { LucideIcon } from 'lucide-react'
import { Clapperboard, FileText, GalleryHorizontalEnd, Image, Type, Video } from 'lucide-react'
import { cn } from '@/lib/cn'
import { LABELS, type PostFormat } from '@/lib/labels'

/** Ícone de cada formato (capa, tabela, filtros). */
export const FORMAT_ICONS: Record<PostFormat, LucideIcon> = {
  reel: Clapperboard,
  carousel: GalleryHorizontalEnd,
  image: Image,
  text: Type,
  document: FileText,
  video: Video,
}

/** Formato do post, por cima da capa. */
export function FormatBadge({ format, className }: { format: PostFormat; className?: string }) {
  const Icon = FORMAT_ICONS[format]
  return (
    <span
      className={cn(
        'inline-flex h-5.5 shrink-0 items-center gap-1.25 rounded-xs bg-scrim px-1.75',
        'text-micro font-medium text-text-primary whitespace-nowrap',
        className,
      )}
    >
      <Icon aria-hidden className="size-3" />
      {LABELS.postFormat[format]}
    </span>
  )
}
