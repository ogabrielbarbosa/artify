import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/cn'

/** Bloco de carregamento; dê o tamanho por `className`. */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn('animate-pulse rounded-sm bg-accent-surface', className)} {...props} />
}
