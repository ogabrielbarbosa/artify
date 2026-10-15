import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

/** Título display 34/500 + subtítulo 15 muted, centralizados acima do card. */
export function AuthHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <h1 className="font-display text-[30px] leading-tight font-medium tracking-[-0.8px] text-text-primary sm:text-[34px]">
        {title}
      </h1>
      <p className="text-[15px] leading-snug text-text-secondary">{subtitle}</p>
    </div>
  )
}

/** Auth Card: f card, r 20, s border, p 32. */
export function AuthCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'flex w-full flex-col rounded-lg border border-border bg-surface p-6 shadow-overlay sm:p-8',
        className,
      )}
    >
      {children}
    </div>
  )
}

/** Cabeçalho dos cards de senha: ícone em caixa 44 + título 24 + descrição. */
export function AuthCardHeader({
  icon: Icon,
  tone = 'neutral',
  title,
  children,
}: {
  icon: LucideIcon
  tone?: 'neutral' | 'success'
  title: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-5">
      <span
        aria-hidden
        className={cn(
          'grid size-11 place-items-center rounded-md border',
          tone === 'success' ? 'border-success/25 bg-success-muted text-success' : 'border-border-strong bg-muted text-text-primary',
        )}
      >
        <Icon className="size-4.5" />
      </span>
      <div className="flex flex-col gap-3">
        <h1 className="font-display text-h2 font-medium text-text-primary">{title}</h1>
        <div className="text-[15px] leading-relaxed text-text-secondary">{children}</div>
      </div>
    </div>
  )
}
