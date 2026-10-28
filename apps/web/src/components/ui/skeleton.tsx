import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/cn'

/** Bloco de carregamento; dê o tamanho por `className`. */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn(
        'animate-shimmer rounded-sm bg-accent-surface bg-[linear-gradient(90deg,transparent_25%,rgb(255_255_255/0.05)_50%,transparent_75%)] bg-size-[200%_100%]',
        className,
      )} {...props} />
}
