import type { LucideIcon } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

/** Botão pílula da landing (.pen: H44/36, p 0/18, r 999): `primary` branco, `outline` com borda. */
export function PillLink({
  href,
  icon: Icon,
  variant = 'primary',
  size = 'lg',
  children,
}: {
  href: string
  icon?: LucideIcon
  variant?: 'primary' | 'outline' | 'ghost'
  size?: 'lg' | 'md'
  children: ReactNode
}) {
  return (
    <Link
      href={href}
      className={cn(
        'group/pill press inline-flex shrink-0 items-center justify-center gap-2 rounded-full px-[18px] text-[14px] font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        size === 'lg' ? 'h-11' : 'h-9 coarse:h-10',
        variant === 'primary' && 'landing-sweep bg-primary text-primary-foreground hover:shadow-[0_0_32px_-4px_#e4ff5766]',
        variant === 'outline' && 'border border-border-strong text-text-primary hover:bg-white/5',
        variant === 'ghost' && 'h-10 text-text-primary hover:bg-white/5',
      )}
    >
      {Icon && <Icon aria-hidden className="size-4 transition-transform duration-300 group-hover/pill:scale-110" />}
      {children}
    </Link>
  )
}

/** Link de texto com seta (.pen "Link": 13/500 + seta 14). */
export function ArrowLink({ href, icon: Icon, children }: { href: string; icon: LucideIcon; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="group/arrow inline-flex items-center gap-1.5 rounded-xs text-[13px] font-medium text-text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
    >
      {children}
      <Icon aria-hidden className="size-3.5 transition-transform duration-300 group-hover/arrow:translate-x-0.5 group-hover/arrow:-translate-y-px" />
    </Link>
  )
}

/** Divisor entre seções: linha `border-strong` e um "+" em cada guia de coluna (só no desktop). */
export function Divider({ inset = true }: { inset?: boolean }) {
  return (
    <div aria-hidden className={cn('relative h-px w-full', inset && 'lg:px-20')}>
      <div className="h-px bg-border-strong" />
      {['left-[69.5px]', 'right-[69.5px]'].map((side) => (
        <svg key={side} viewBox="0 0 21 21" className={cn('absolute -top-2.5 hidden size-[21px] fill-border-strong lg:block', side)}>
          <path d="M10 4c0 3.31371-2.68629 6-6 6l-4 0 0 1 4 0c3.31371 0 6 2.68629 6 6l0 4 1 0 0-4c0-3.31371 2.68629-6 6-6l4 0 0-1-4 0c-3.31371 0-6-2.68629-6-6l0-4-1 0 0 4z" />
        </svg>
      ))}
    </div>
  )
}
